'use strict'

//寫入模型檔(JS原始碼)之外來文字之單一出口(rulebook R12): 資料庫內之名稱、型別、預設值、註解、列舉值是資料, 不可信也不保證只含英數;
//寫入模型檔之每一段外來文字一律經本檔函數轉為JS字串字面值(或由字串字面值組成之固定形狀), 其內容永遠只是字串, 不會成為程式碼;
//本檔為CommonJS(auto-sequelize.js無法同步載入ESM), 不依賴任何套件


//ESC, 需跳脫之字元: 反斜線、控制字元(C0含NUL與換行、DEL、C1)、行分隔與段分隔(U+2028、U+2029)、雙向控制字元(U+200E、U+200F、U+202A~U+202E、U+2066~U+2069, 使原始碼顯示與實際內容不同)
// eslint-disable-next-line no-control-regex
let RE_ESC = /[\\\u0000-\u001f\u007f-\u009f\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u

//NAMED, 有簡寫之跳脫(其餘一律\xHH或\uHHHH; NUL不用\0, 以免其後接數字時成為八進位跳脫)
let NAMED = { '\b': '\\b', '\t': '\\t', '\n': '\\n', '\v': '\\v', '\f': '\\f', '\r': '\\r', '\\': '\\\\' }

//RE_ID, 可不加引號當屬性名之識別字
let RE_ID = /^[A-Za-z_$][A-Za-z0-9_$]*$/

//RE_FN, 預設值視為函數呼叫之形狀: 識別字(可含點)加(), 完全符合才算
let RE_FN = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*\(\)$/


//hex, 轉為固定位數之小寫十六進位
function hex(n, len) {
    let s = n.toString(16)
    while (s.length < len) {
        s = '0' + s
    }
    return s
}


//jsStr, 任意文字轉為JS字串字面值(含起訖引號): quote為'\''(預設)或'"'; 跳脫反斜線、所用之引號、控制字元(含換行與NUL)、U+2028、U+2029、雙向控制字元與單獨之代理字元(成對之代理字元原樣保留);
//不含上列字元之文字(如英數、底線、空白、中文)原樣置於引號內; 非字串者先以String(v)轉為字串, 無法轉換者(如無原型之物件、toString拋錯者)拋TypeError(由呼叫端轉為reject)
function jsStr(v, quote) {
    let q = quote === '"' ? '"' : '\''
    let s = typeof v === 'string' ? v : String(v)
    let out = ''
    for (let i = 0; i < s.length; i++) {
        let c = s[i]
        let n = s.charCodeAt(i)
        if (c === q) {
            out += '\\' + q
        }
        else if (n >= 0xd800 && n <= 0xdbff) {
            //高代理字元: 其後接低代理字元者成對保留, 否則單獨者跳脫
            let m = i + 1 < s.length ? s.charCodeAt(i + 1) : 0
            if (m >= 0xdc00 && m <= 0xdfff) {
                out += c + s[i + 1]
                i++
            }
            else {
                out += '\\u' + hex(n, 4)
            }
        }
        else if (n >= 0xdc00 && n <= 0xdfff) {
            out += '\\u' + hex(n, 4)
        }
        else if (RE_ESC.test(c)) {
            if (Object.prototype.hasOwnProperty.call(NAMED, c)) {
                out += NAMED[c]
            }
            else if (n <= 0xff) {
                out += '\\x' + hex(n, 2)
            }
            else {
                out += '\\u' + hex(n, 4)
            }
        }
        else {
            out += c
        }
    }
    return q + out + q
}


//jsKey, 物件字面值之屬性名: 一律為字串字面值; '__proto__'於物件字面值之字串寫法會設定原型而非自有屬性, 故改為計算鍵['__proto__']
function jsKey(name) {
    let lit = jsStr(name)
    return name === '__proto__' ? '[' + lit + ']' : lit
}


//jsProp, 設定鍵名(如defaultValue、type): 為識別字者原樣, 否則同jsKey(sequelize方言所給之鍵皆為識別字, 此為防禦)
function jsProp(name) {
    let s = typeof name === 'string' ? name : String(name)
    return RE_ID.test(s) && s !== '__proto__' ? s : jsKey(s)
}


//jsVal, 單一值之字面值: 布林與有限數字為其字面值, null與undefined為其關鍵字, 其餘(含字串、非有限數字、物件)為字串字面值
function jsVal(v) {
    if (typeof v === 'boolean') {
        return v ? 'true' : 'false'
    }
    if (typeof v === 'number' && isFinite(v)) {
        return String(v === 0 ? 0 : v)
    }
    if (v === null) {
        return 'null'
    }
    if (v === undefined) {
        return 'undefined'
    }
    return jsStr(v)
}


//jsEnum, 列舉型別之寫法: 'ENUM(' + 各值之字串字面值以','相接 + ')'(其前接'DataTypes.'即為模型檔之型別運算式); quote同jsStr
function jsEnum(vals, quote) {
    let ss = []
    for (let v of vals) {
        ss.push(jsStr(v, quote))
    }
    return 'ENUM(' + ss.join(',') + ')'
}


//jsPlain, 非型別屬性(comment、autoIncrement等)之值: 空值(null、undefined、false、0)原樣, 空字串為"", 其餘為雙引號之字串字面值(同修前之輸出, 如autoIncrement為"true")
function jsPlain(v) {
    if (v === '') {
        return '""'
    }
    if (!v) {
        return String(v)
    }
    return jsStr(v, '"')
}


//jsLen, 型別字串內之長度括號(如'(11)'), 只取'(數字)'之形狀, 無者為''
function jsLen(attr) {
    let m = /\(\d+\)/.exec(attr)
    return m === null ? '' : m[0]
}


//isFnDefault, 預設值字串是否為函數呼叫之形狀(識別字可含點加()), 其餘一律為字串
function isFnDefault(s) {
    return typeof s === 'string' && RE_FN.test(s)
}


//parseEnum, 解析型別字串'ENUM(\'a\',\'b\')'(mysql、mariadb之寫法: 值以單引號包住, 單引號以''或\'表示, 反斜線跳脫同mysql字串字面值)為值之陣列; 不符此形狀者回傳null(視為無法對應之型別字串)
function parseEnum(type) {
    if (typeof type !== 'string' || type.indexOf('ENUM(') !== 0 || type[type.length - 1] !== ')') {
        return null
    }
    let body = type.slice(5, -1)
    let vals = []
    let i = 0
    let n = body.length
    if (n === 0) {
        return vals
    }
    while (i < n) {
        if (body[i] !== '\'') {
            return null
        }
        i++
        let v = ''
        let closed = false
        while (i < n) {
            let c = body[i]
            if (c === '\'') {
                if (body[i + 1] === '\'') {
                    v += '\''
                    i += 2
                    continue
                }
                closed = true
                i++
                break
            }
            if (c === '\\') {
                if (i + 1 >= n) {
                    return null
                }
                let d = body[i + 1]
                let map = { '0': '\0', 'b': '\b', 'n': '\n', 'r': '\r', 't': '\t', 'Z': '\x1a' }
                if (Object.prototype.hasOwnProperty.call(map, d)) {
                    v += map[d]
                }
                else if (d === '%' || d === '_') {
                    v += '\\' + d
                }
                else {
                    v += d
                }
                i += 2
                continue
            }
            v += c
            i++
        }
        if (!closed) {
            return null
        }
        vals.push(v)
        if (i === n) {
            break
        }
        if (body[i] !== ',') {
            return null
        }
        i++
        if (i === n) {
            return null
        }
    }
    return vals
}


module.exports = { jsStr, jsKey, jsProp, jsVal, jsEnum, jsPlain, jsLen, isFnDefault, parseEnum }
