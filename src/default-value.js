'use strict'

//預設值原文之判讀(rulebook R22): 資料庫所存之預設值原文(SQL)分為文字、數字、其餘SQL與沒有值四種, 供寫入模型檔(見auto-sequelize.js之renderKnown);
//sequelize之describeTable會刪去預設值內之引號與轉型, 分不出文字與運算式, 故各方言另取原文交本檔判讀.
//回傳{ kind, val, sql }: kind為'text'(val為文字之內容)、'num'(val為數字之文字)、'sql'(函數、關鍵字、運算式)、'null'(預設值即為NULL)、'auto'(只能由資料庫自行填入);
//sql為可直接用於INSERT與建表語句之SQL('null'與'auto'者無)
//(sqlite之運算式須以括號包住才可用於建表語句, 其餘方言不必)


//RE_SQLITE_QUOTED, sqlite之預設值原文中實際值為其內容者: '...'、"..."、`...`(引號加倍表示一個)與[...]; 後三者於sqlite為識別字之寫法, 作為預設值時亦為文字
let RE_SQLITE_QUOTED = /^(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\])$/

//RE_SQLITE_WORD, sqlite未加引號之單字: 作為預設值時為文字(localtime、localtimestamp亦同), RE_SQLITE_KEYWORD所列者除外
let RE_SQLITE_WORD = /^[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*$/
let RE_SQLITE_KEYWORD = /^(current_timestamp|current_date|current_time|true|false)$/i

//RE_SQLITE_LITERAL, 不加括號即可作為建表語句之預設值者: 位元組字面值與十六進位數字
let RE_SQLITE_LITERAL = /^(x'[0-9a-f]*'|[+-]?0x[0-9a-f]+)$/i

//RE_NUM, 十進位數字(可有正負號與指數)
let RE_NUM = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i

//RE_MSSQL_TEXT, mssql之字串字面值'...'與N'...'(單引號以''表示; N為Unicode字串之前綴, 非內容)
let RE_MSSQL_TEXT = /^N?'((?:[^']|'')*)'$/i

//RE_MSSQL_AUTO, 只准用於欄之預設值而不能用於INSERT之mssql函數
let RE_MSSQL_AUTO = /^newsequentialid\s*\(\s*\)$/i

//PG_CAST, postgres之轉型(::型別名稱), 型別名稱可為加雙引號者, 可帶精度與[]
let PG_CAST = '(?:::(?:"(?:[^"]|"")*"|[\\w .,()[\\]])+)?'

//RE_PG_TEXT、RE_PG_NULL, postgres之字串字面值與NULL, 其後至多一個轉型
let RE_PG_TEXT = new RegExp('^\'((?:[^\']|\'\')*)\'' + PG_CAST + '$')
let RE_PG_NULL = new RegExp('^null' + PG_CAST + '$', 'i')


//isWrapped, 整段是否為一對相配之外括號所包住; 引號('、"、`)與方括號內之括號不計
function isWrapped(s) {
    if (s[0] !== '(' || s[s.length - 1] !== ')') {
        return false
    }
    let depth = 0
    let end = ''
    for (let i = 0; i < s.length; i++) {
        let c = s[i]
        if (end !== '') {
            //加倍之引號視為結束後隨即開始, 結果相同
            if (c === end) end = ''
        }
        else if (c === '\'' || c === '"' || c === '`') {
            end = c
        }
        else if (c === '[') {
            end = ']'
        }
        else if (c === '(') {
            depth++
        }
        else if (c === ')') {
            depth--
            if (depth === 0) return i === s.length - 1
        }
    }
    return false
}


//quoteText, 文字之SQL字串字面值(單引號加倍)
function quoteText(s) {
    return '\'' + s.replace(/'/g, '\'\'') + '\''
}


//sqliteText, sqlite之預設值原文為文字者回傳其內容, 不是文字者回傳null
function sqliteText(o) {
    let m = RE_SQLITE_QUOTED.exec(o)
    if (m === null) {
        return RE_SQLITE_WORD.test(o) && !RE_SQLITE_KEYWORD.test(o) ? o : null
    }
    if (m[1] !== undefined) {
        return m[1].replace(/''/g, '\'')
    }
    if (m[2] !== undefined) {
        return m[2].replace(/""/g, '"')
    }
    return m[3] !== undefined ? m[3].replace(/``/g, '`') : m[4]
}


//sqliteSql, sqlite之關鍵字、字面值與運算式之SQL: 運算式於建表語句內須以括號包住; 含註解記號者於右括號前換行, 使--之註解不及於其後
function sqliteSql(o) {
    if (o.indexOf('--') >= 0) {
        return '(' + o + '\n)'
    }
    return RE_SQLITE_KEYWORD.test(o) || RE_SQLITE_LITERAL.test(o) || isWrapped(o) ? o : '(' + o + ')'
}


//readSqlite, sqlite之預設值原文(PRAGMA table_xinfo之dflt_value, 已去除運算式之外括號)
function readSqlite(o) {
    if (/^null$/i.test(o)) {
        return { kind: 'null' }
    }
    if (RE_NUM.test(o)) {
        return { kind: 'num', val: o, sql: o }
    }
    let val = sqliteText(o)
    if (val !== null) {
        return { kind: 'text', val, sql: quoteText(val) }
    }
    return { kind: 'sql', sql: sqliteSql(o) }
}


//readMssql, mssql之預設值原文(sys.default_constraints之definition): 伺服器以一至多層括號包住, 去除成對之外括號後判讀; 沒有原文者(以sp_bindefault繫結之預設值)由資料庫自行填入
function readMssql(o) {
    if (o === null) {
        return { kind: 'auto' }
    }
    let s = o.trim()
    while (isWrapped(s)) {
        s = s.slice(1, -1).trim()
    }
    if (/^null$/i.test(s)) {
        return { kind: 'null' }
    }
    if (RE_MSSQL_AUTO.test(s)) {
        return { kind: 'auto' }
    }
    if (RE_NUM.test(s)) {
        return { kind: 'num', val: s, sql: s }
    }
    let m = RE_MSSQL_TEXT.exec(s)
    if (m !== null) {
        return { kind: 'text', val: m[1].replace(/''/g, '\''), sql: s }
    }
    return { kind: 'sql', sql: s }
}


//readPostgres, postgres之預設值原文(pg_get_expr所給者)
function readPostgres(o) {
    if (RE_PG_NULL.test(o)) {
        return { kind: 'null' }
    }
    if (RE_NUM.test(o)) {
        return { kind: 'num', val: o, sql: o }
    }
    let m = RE_PG_TEXT.exec(o)
    if (m !== null) {
        return { kind: 'text', val: m[1].replace(/''/g, '\''), sql: o }
    }
    return { kind: 'sql', sql: o }
}


//sqliteAffinity, sqlite依宣告之型別文字決定之親和性: 'num'(整數、實數、數值)、'text'、'none'(BLOB或未宣告型別)
function sqliteAffinity(type) {
    if (/int/i.test(type)) return 'num'
    if (/char|clob|text/i.test(type)) return 'text'
    return type === '' || /blob/i.test(type) ? 'none' : 'num'
}


//isPlainNum, 數字之寫法是否即為其轉成文字後之寫法(沒有正號、前導零、尾端之零與指數, 至多15位有效數字)
function isPlainNum(s) {
    return /^-?\d+(\.\d{1,4})?$/.test(s) && String(Number(s)) === s && s.replace(/\D/g, '').length <= 15
}


//keepsString, 文字或數字之預設值寫成字串而由模型寫入時, 資料庫所存之值是否與其自己之預設值相同; type為資料庫所給之型別文字
function keepsString(dialect, type, { kind, val }) {
    if (dialect === 'mssql' && /money|binary|image|variant/i.test(type)) {
        //模型寫入之字串為nvarchar: 不隱含轉為二進位, 於sql_variant則存成字串而非數字
        return false
    }
    if (dialect === 'postgres' && /^(small|big)?int(eger)?$/i.test(type)) {
        //整數欄不收含小數點之字串, 而資料庫自己之預設值於存入時捨入
        return /^-?\d+$/.test(val)
    }
    if (kind === 'text') {
        return true
    }
    if (dialect === 'sqlite') {
        let aff = sqliteAffinity(type)
        return aff === 'num' || (aff === 'text' && isPlainNum(val))
    }
    if (dialect === 'mssql') {
        //整數欄不收含小數點之字串; 含指數者小數欄不收
        return /^(0|-?[1-9]\d*)$/.test(val) || (/^-?(0|[1-9]\d*)\.\d+$/.test(val) && !/int/i.test(type))
    }
    return true
}


module.exports = { readSqlite, readMssql, readPostgres, keepsString, isWrapped }
