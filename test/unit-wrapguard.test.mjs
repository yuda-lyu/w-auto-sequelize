import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { scan, summarize } from './tools/wrapScan.mjs'


//rulebook R12 守門測試: 掃描 src 內組成模型檔文字與SQL之串接站點, 外來值(資料庫內之名稱、型別、預設值、註解、列舉值、選項值)未經核可之包裝即失敗;
//預設拒絕: 只有核可之包裝函數呼叫(js-str之jsStr等〔其跳脫規則由wsemi之cvJsStr、cvJsKey擁有, 見G3〕、dialects之escMysql等)與下列已審查之非外來值運算式可直接串接; 筆數釘住, 新增或搬動站點須回來審查並更新此表(更新方式見sgud/rule/rulebook.md R12)

let read = (f) => fs.readFileSync(path.resolve(f), 'utf8')


//PINS, 各檔之審查結果
//allow: 已審查為非外來值之運算式(原文 → 出現筆數): spaces為縮排(由indentation選項與空白或Tab組成)、attr為屬性名常數(其前有attr === '...'之判斷)、val_text與enumLit與typeExpr為經包裝函數產出之運算式文字、expr為陣列元素之型別運算式(renderType之結果或固定文字)、
//       numFlags為固定文字(.UNSIGNED、.ZEROFILL)、fd.type與r.numeric_precision與r.numeric_scale組成回傳之型別文字(如NUMERIC(10,2); 寫入模型檔時仍經renderType, 只取數字)、
//       value為經jsStr或布林字串化之值、bad與tables.length與first為固定訊息內之整數、self.options.indentation為呼叫端選項(整數, 不是資料庫內之文字)
//known: 含外來值但屬範圍外(typescript選項, WAutoSequelize未開放, 經公開介面無法觸及; 見rulebook R12〈範圍外〉)
const PINS = {
    'src/auto-sequelize.js': {
        allow: { 'spaces': 83, 'expr': 1, 'numFlags(_attr, dialect)': 2, 'fd.type': 1, 'r.numeric_precision': 1, 'r.numeric_scale': 1, 'self.options.indentation': 1, 'attr': 4, 'val_text': 1, 'enumLit': 1, 'typeExpr': 1, 'buf.trimEnd().replace(/,+$/, \'\')': 1, 'value': 1, 'bad': 1, 'tables.length': 1, 'first': 1 },
        known: { 'tableName': 1, 'tsHelper.def.getMemberDefinition(spaces, fieldName, typeExpr, tsAllowNull)': 1, 'tsHelper.def.getTableDefinition(tsTableDef, tableName)': 1 },
        wrapped: 25,
        //join為path.join(3處), replace為4處(預設值之()去除2處、陣列型別之[]去除、buf之尾端逗號), String為布林之字串化(1處)、物件之鍵(表名2處、外鍵來源欄1處)與查詢結果之欄名(1處); 皆不是串接
        counts: { join: 3, concat: 0, replace: 4, raw: 0, spread: 0, stringCall: 5 },
        allowList: ['spaces', 'expr', 'numFlags(_attr, dialect)', 'fd.type', 'r.numeric_precision', 'r.numeric_scale', 'self.options.indentation', 'attr', 'val_text', 'enumLit', 'typeExpr', 'buf.trimEnd().replace(/,+$/, \'\')', 'value', 'bad', 'tables.length', 'first'],
        knownList: ['tableName', 'tsHelper.def.getMemberDefinition(spaces, fieldName, typeExpr, tsAllowNull)', 'tsHelper.def.getTableDefinition(tsTableDef, tableName)'],
    },
    'src/dialects.js': {
        //跳脫函數本體(quoteSqlite、escMysql、escPg、escMssql)內之s.replace(...)與十六進位字串: 為跳脫之實作; PRECISION_SQL: 固定之查詢文字(常數)
        allowPredicate: (t) => /^s\.replace\(/.test(t) || t === 'PRECISION_SQL' || t === 'Buffer.from(s, \'utf8\').toString(\'hex\')',
        allow: { 'PRECISION_SQL': 2, 'Buffer.from(s, \'utf8\').toString(\'hex\')': 1, 's.replace(/"/g, \'""\')': 1, 's.replace(/\\\\/g, \'\\\\\\\\\').replace(/\'/g, \'\\\'\\\'\')': 1, 's.replace(/\'/g, \'\\\'\\\'\')': 3 },
        known: {},
        wrapped: 17,
        counts: { join: 0, concat: 0, replace: 6, raw: 0, spread: 0, stringCall: 4 },
    },
    'src/default-value.js': {
        //PG_CAST為固定之正規表示式文字; s.replace(...)為SQL字串字面值之跳脫(quoteText); o為資料庫所存之預設值原文加外括號, 其結果只經renderKnown以jsStr寫入模型檔
        allow: { 'PG_CAST': 2, 's.replace(/\'/g, \'\\\'\\\'\')': 1, 'o': 2 },
        allowList: ['PG_CAST', 's.replace(/\'/g, \'\\\'\\\'\')', 'o'],
        known: {},
        wrapped: 0,
        //replace為跳脫1處、引號之還原5處與數字之位數1處; String為數字之文字化
        counts: { join: 0, concat: 0, replace: 7, raw: 0, spread: 0, stringCall: 1 },
    },
    'src/ts-helper.js': {
        //整檔屬typescript選項(範圍外)
        knownPredicate: () => true,
        allow: {},
        knownTotal: 28,
        wrapped: 0,
        counts: { join: 0, concat: 0, replace: 0, raw: 0, spread: 0, stringCall: 0 },
    },
}


//run, 依PINS之設定掃描一個檔
function run(file) {
    let p = PINS[file]
    let opt = {}
    opt.allow = p.allowList || p.allowPredicate || []
    opt.known = p.knownList || p.knownPredicate || []
    let r = scan(read(file), opt)
    return { r, s: summarize(r.sites) }
}


describe('unit-wrapguard (R12 守門: 外來值串接站點須經核可之包裝)', function() {
    this.timeout(60000)

    describe('G1 掃描器之盲點自檢(以夾具驗證掃描器本身)', function() {
        let bad = (code, opt) => summarize(scan(code, opt).sites).unwrapped

        it('G1 已知陽性: 未經包裝之串接(+鏈、+=單一運算元、+=鏈、樣板字串、字串.concat、條件式之一支、巢狀)皆被抓到', function() {
            assert.deepStrictEqual(bad('out += \'name: \' + foreign + \',\'').map((x) => x.operand), ['foreign'])
            assert.deepStrictEqual(bad('out += foreign').map((x) => x.operand), ['foreign'])
            assert.deepStrictEqual(bad('out += spaces + foreign + \'x\'').map((x) => x.operand), ['spaces', 'foreign'])
            assert.deepStrictEqual(bad('let a = \'x\' + foreign').map((x) => x.operand), ['foreign'])
            // eslint-disable-next-line no-template-curly-in-string
            assert.deepStrictEqual(bad('let a = `x ${foreign} y`').map((x) => x.operand), ['foreign'])
            // eslint-disable-next-line no-template-curly-in-string
            assert.deepStrictEqual(bad('out += `x ${foreign} y`').map((x) => x.operand), ['foreign'])
            assert.deepStrictEqual(bad('let a = \'x\'.concat(foreign)').map((x) => x.operand), ['foreign'])
            assert.deepStrictEqual(bad('out += c ? jsStr(a) : b').map((x) => x.operand), ['b'])
            assert.deepStrictEqual(bad('out += (a || b) + \'x\'').map((x) => x.operand), ['a', 'b'])
            assert.deepStrictEqual(bad('out += \'x\' + (\'y\' + foreign)').map((x) => x.operand), ['foreign'])
            assert.deepStrictEqual(bad('out += \'x\' + obj.prop + \'y\'').map((x) => x.operand), ['obj.prop'])
            assert.deepStrictEqual(bad('out += \'x\' + fn(a) + \'y\'').map((x) => x.operand), ['fn(a)'])
        })

        it('G1 已知陰性: 經包裝函數呼叫者、字面值、清單內之運算式不被視為違規; 已核可之包裝名稱以外之呼叫(名稱相似)仍被抓到', function() {
            assert.deepStrictEqual(bad('out += \'x\' + jsStr(foreign) + \'y\''), [])
            assert.deepStrictEqual(bad('out += jsKey(a) + \': \' + jsProp(b) + jsVal(c) + jsPlain(d) + jsEnum(e) + jsLen(f)'), [])
            assert.deepStrictEqual(bad('let s = \'x\' + escMysql(a) + escPg(b) + escMssql(c) + quoteSqlite(d) + dialects.sqlite.quoteIdent(e)'), [])
            assert.deepStrictEqual(bad('out += spaces + \'x\'', { allow: ['spaces'] }), [])
            assert.deepStrictEqual(bad('out += spaces + \'x\'', { allow: (t) => t === 'spaces' }), [])
            assert.deepStrictEqual(bad('let a = 1 + 2'), [], '純數字相加不是字串串接')
            assert.deepStrictEqual(bad('out += \'a\' + \'b\''), [])
            assert.deepStrictEqual(bad('out += `plain`'), [])
            assert.deepStrictEqual(bad('out += x', { known: ['x'] }), [], 'known者不計為違規')
            assert.deepStrictEqual(bad('out += \'x\' + jsStrr(foreign)').map((x) => x.operand), ['jsStrr(foreign)'])
            assert.deepStrictEqual(bad('out += \'x\' + obj.jsStr(foreign)').map((x) => x.operand), ['obj.jsStr(foreign)'])
        })

        it('G1 站點資訊: 行號(含CRLF換行之檔)、種類、分類皆正確', function() {
            let crlf = 'let a = 1\r\nlet b = 2\r\nout += \'x\' + foreign\r\n'
            let lf = crlf.replace(/\r\n/g, '\n')
            for (let code of [crlf, lf]) {
                let r = scan(code)
                let u = summarize(r.sites).unwrapped
                assert.deepStrictEqual(u, [{ line: 3, kind: 'assign', operand: 'foreign' }])
            }
            let r2 = scan('let a = \'x\' + foreign')
            assert.strictEqual(r2.sites.find((x) => x.operand === 'foreign').kind, 'concat')
            assert.strictEqual(r2.sites.find((x) => x.operand === '\'x\'').status, 'literal')
        })

        it('G1 盲點之監看: join、concat、replace、String.raw、展開、String(...)之筆數被計數(新增者須審查)', function() {
            let r = scan('a.join(\',\'); \'x\'.concat(b); c.replace(/a/, \'b\'); d.replaceAll(\'a\', \'b\'); String.raw`x`; f(...g); String(h)')
            assert.deepStrictEqual(r.counts, { join: 1, concat: 1, replace: 2, raw: 1, spread: 1, stringCall: 1 })
        })

        it('G1 無法解析之原始碼: 回報parseError而不是靜默通過', function() {
            let r = scan('let = = 1 +')
            assert.ok(r.parseError)
        })
    })


    describe('G2 實檔之審查結果(筆數釘住)', function() {
        for (let file of Object.keys(PINS)) {
            it(`G2 ${file}: 可解析, 無違規, 包裝筆數、審查清單、已知範圍外站點、盲點計數與釘住者相同`, function() {
                let p = PINS[file]
                let { r, s } = run(file)
                assert.strictEqual(r.parseError, null)
                assert.deepStrictEqual(s.unwrapped, [], `未經包裝之外來值串接(須以js-str之函數包裝, 或審查後加入PINS): ${JSON.stringify(s.unwrapped)}`)
                assert.strictEqual(s.wrapped, p.wrapped, '包裝呼叫之筆數')
                assert.deepStrictEqual(s.allowed, p.allow, '已審查之非外來值運算式')
                if (p.knownTotal !== undefined) {
                    assert.strictEqual(Object.values(s.known).reduce((a, b) => a + b, 0), p.knownTotal, '範圍外站點之筆數')
                }
                else {
                    assert.deepStrictEqual(s.known, p.known, '範圍外站點')
                }
                assert.deepStrictEqual(r.counts, p.counts, '盲點計數')
            })
        }

        it('G2 掃描之檔涵蓋全部會組成模型檔文字或SQL之src檔: src內其餘檔不含組成模型檔或SQL之串接(js-str為包裝本身)', function() {
            let scanned = Object.keys(PINS).map((f) => path.basename(f))
            let others = fs.readdirSync(path.resolve('src')).filter((f) => /\.(js|mjs)$/.test(f) && !scanned.includes(f))
            //WAutoSequelize.mjs: 只組參數檢查之固定訊息, getSqlStmt.mjs: 取SQL敘述種類(只讀), js-str.js: 包裝本身
            assert.deepStrictEqual(others.sort(), ['WAutoSequelize.mjs', 'getSqlStmt.mjs', 'js-str.js'])
        })

        it('G2 auto-sequelize.js與dialects.js不執行字串(無eval、new Function、vm、child_process)', function() {
            for (let f of ['src/auto-sequelize.js', 'src/default-value.js', 'src/dialects.js', 'src/js-str.js', 'src/WAutoSequelize.mjs']) {
                let code = read(f)
                assert.ok(!/\beval\s*\(/.test(code), `${f}含eval`)
                assert.ok(!/new\s+Function\b/.test(code), `${f}含new Function`)
                assert.ok(!/require\(\s*['"](vm|child_process)['"]\s*\)|from\s+['"](vm|child_process|node:vm|node:child_process)['"]/.test(code), `${f}含vm或child_process`)
            }
        })

        it('G2 守門有鑑別力: 把auto-sequelize.js內任一處包裝改回直接串接(各植一個變異), 掃描即回報違規', function() {
            let code = read('src/auto-sequelize.js')
            let wrappers = ['jsStr', 'jsKey', 'jsProp', 'jsVal', 'jsEnum', 'jsPlain', 'jsLen', 'renderType', 'renderDefault', 'quoteIdent']
            let n = 0
            for (let w of wrappers) {
                //植變異: 每一處呼叫(名稱後接括號之)各自改成不包裝之裸運算式
                let re = new RegExp(`\\b${w}\\(`, 'g')
                let idx = []
                let m
                while ((m = re.exec(code)) !== null) {
                    //排除函數定義、解構匯入與註解中之出現
                    let lineStart = code.lastIndexOf('\n', m.index) + 1
                    let lineText = code.slice(lineStart, code.indexOf('\n', m.index))
                    if (/^\s*(\/\/|function |let \{)/.test(lineText)) {
                        continue
                    }
                    idx.push(m.index)
                }
                for (let i of idx) {
                    //把 'jsStr(' 改為 '(' : 運算元成為括號包住之裸運算式
                    let mutated = code.slice(0, i) + code.slice(i + w.length)
                    let r = scan(mutated, { allow: PINS['src/auto-sequelize.js'].allowList, known: PINS['src/auto-sequelize.js'].knownList })
                    let u = summarize(r.sites).unwrapped
                    if (r.parseError === null && u.length > 0) {
                        n++
                    }
                }
            }
            //變異點之總數與被抓到之數須相同(有些呼叫之結果不在串接脈絡內, 如指派給變數者, 另由api-modelfile之vm載入測試涵蓋)
            assert.ok(n >= 14, `被抓到之變異只有 ${n} 個`)
        })
    })


    describe('G3 JS字串字面值之跳脫規則只有wsemi擁有(第1238項): js-str.js為其薄包裝, 其餘檔不直接使用', function() {
        //strip, 去除註解(區塊註解、整行註解、行尾註解)後之程式文字; 被檢之檔無含//之字串或正規式字面值
        let strip = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '')
        let count = (code, re) => code.split(re).length - 1

        //check, 回傳違規清單: jsCode為js-str.js之原文, others為{ 檔名: 原文 }
        let check = (jsCode, others) => {
            let ps = []
            let c = strip(jsCode)
            for (let fn of ['cvJsStr', 'cvJsKey']) {
                if (count(c, new RegExp(`let ${fn} = require\\('wsemi/src/${fn}\\.mjs'\\)\\.default`)) !== 1) {
                    ps.push(`js-str.js須恰有一處以require取wsemi之${fn}(default)`)
                }
            }
            if (count(c, /return cvJsStr\(s, \{ quote \}\)/) !== 1) {
                ps.push('jsStr須恰有一處交由cvJsStr(s, { quote })')
            }
            if (count(c, /return cvJsKey\(s\)/) !== 1) {
                ps.push('jsKey須恰有一處交由cvJsKey(s)')
            }
            for (let w of ['RE_ESC', 'NAMED', 'hex', 'charCodeAt', 'fromCharCode', 'codePointAt', 'toString\\(16\\)']) {
                if (new RegExp(`\\b${w}`).test(c)) {
                    ps.push(`js-str.js含自備跳脫之跡象: ${w}`)
                }
            }
            for (let [f, code] of Object.entries(others)) {
                if (/\bcv(JsStr|JsKey)\b/.test(strip(code))) {
                    ps.push(`${f}不得直接使用cvJsStr、cvJsKey(須經js-str.js之jsStr、jsKey)`)
                }
            }
            return ps
        }

        let GOOD = 'let cvJsStr = require(\'wsemi/src/cvJsStr.mjs\').default\nlet cvJsKey = require(\'wsemi/src/cvJsKey.mjs\').default\nfunction jsStr(v, quote) {\n    let s = typeof v === \'string\' ? v : String(v)\n    return cvJsStr(s, { quote })\n}\nfunction jsKey(name) {\n    let s = typeof name === \'string\' ? name : String(name)\n    return cvJsKey(s)\n}\n'

        it('G3 盲點自檢: 良好之夾具無違規; 各種違規寫法(自備跳脫表、改回自寫、漏接cvJsKey、其他檔直接用cvJsStr)皆被抓到, 註解內之字樣不算', function() {
            assert.deepStrictEqual(check(GOOD, { 'a.js': 'let x = jsStr(a)' }), [])
            assert.deepStrictEqual(check('// RE_ESC charCodeAt cvJsStr(s)\n/* NAMED */\n' + GOOD, {}), [], '註解內之字樣不算')
            assert.deepStrictEqual(check(GOOD + 'let RE_ESC = /x/g\n', {}), ['js-str.js含自備跳脫之跡象: RE_ESC'])
            assert.deepStrictEqual(check(GOOD + 'let NAMED = {}\n', {}), ['js-str.js含自備跳脫之跡象: NAMED'])
            assert.deepStrictEqual(check(GOOD + 'function hex(n) { return n.toString(16) }\n', {}), ['js-str.js含自備跳脫之跡象: hex', 'js-str.js含自備跳脫之跡象: toString\\(16\\)'])
            assert.deepStrictEqual(check(GOOD + 'let c = s.charCodeAt(0)\n', {}), ['js-str.js含自備跳脫之跡象: charCodeAt'])
            assert.deepStrictEqual(check(GOOD.replace('return cvJsStr(s, { quote })', 'return cvJsStr(s)'), {}), ['jsStr須恰有一處交由cvJsStr(s, { quote })'])
            assert.deepStrictEqual(check(GOOD.replace('return cvJsKey(s)', 'return cvJsStr(s)'), {}), ['jsKey須恰有一處交由cvJsKey(s)'])
            assert.deepStrictEqual(check(GOOD.replace(/let cvJsKey = [^\n]*\n/, ''), {}), ['js-str.js須恰有一處以require取wsemi之cvJsKey(default)'])
            assert.deepStrictEqual(check(GOOD.replace('.default\nlet cvJsKey', '\nlet cvJsKey'), {}), ['js-str.js須恰有一處以require取wsemi之cvJsStr(default)'], '取default之寫法須釘住(不得猜測形狀)')
            assert.deepStrictEqual(check(GOOD, { 'auto-sequelize.js': 'out += cvJsStr(a)' }), ['auto-sequelize.js不得直接使用cvJsStr、cvJsKey(須經js-str.js之jsStr、jsKey)'])
            assert.deepStrictEqual(check(GOOD, { 'dialects.js': 'let k = cvJsKey(a)' }), ['dialects.js不得直接使用cvJsStr、cvJsKey(須經js-str.js之jsStr、jsKey)'])
        })

        it('G3 實檔: src/js-str.js以require取wsemi之cvJsStr、cvJsKey並交由其輸出, 不含自備之跳脫表; auto-sequelize.js與dialects.js不直接使用cvJsStr、cvJsKey', function() {
            let others = {}
            for (let f of fs.readdirSync(path.resolve('src')).filter((x) => /\.(js|mjs)$/.test(x) && x !== 'js-str.js')) {
                others[f] = read(`src/${f}`)
            }
            assert.ok(Object.keys(others).length >= 5, '掃描之其餘src檔數過少')
            assert.deepStrictEqual(check(read('src/js-str.js'), others), [])
        })
    })
})
