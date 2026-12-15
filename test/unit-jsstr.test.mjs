import assert from 'assert'
import vm from 'vm'
import { createRequire } from 'module'
import { DANGER } from './tools/dangerStrs.mjs'

let require = createRequire(import.meta.url)
let { jsStr, jsKey, jsProp, jsVal, jsEnum, jsPlain, jsLen, isFnDefault, parseEnum } = require('../src/js-str.js')


//rulebook R12: 寫入模型檔之外來文字之單一出口(src/js-str.js)之單元測試; 以vm求值字面值, 與原文逐字比對(往返)

//RAW, 字面值內不得出現之原始字元(控制字元、DEL、C1、行終止字元、雙向控制字元)
// eslint-disable-next-line no-control-regex
let RAW = /[\u{0}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u

//ev, 以vm(獨立context)求值運算式; 求值時若執行了外來之程式碼則X被設定
function ev(code) {
    let ctx = vm.createContext({})
    let v = vm.runInContext(code, ctx)
    return { v, globals: Object.getOwnPropertyNames(ctx) }
}


//rng, 固定種子之偽亂數(mulberry32), 使隨機案可重現
function rng(seed) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}


describe('unit-jsstr (R12 src/js-str.js)', function() {
    this.timeout(60000)

    describe('jsStr', function() {
        it('往返: 語料每一筆(單引號與雙引號兩種)求值後與原文逐字相同, 字面值內無原始危險字元, 求值不設定全域', function() {
            let extra = ['a\u{0}b', 'a\u{0}1', '\u{0}', 'a\u{d800}b', 'a\u{dc00}', '\u{d83d}', '\u{de00}', '\u{d83d}\u{de00}', '\u{de00}\u{d83d}', 'a\u{1f600}b', '', ' ', '\\', '\\\\', '\\\'', '\'', '"', '`', '$', '${', '\u{feff}', '\u{ffff}', '\u{fffe}']
            for (let s of [...DANGER.map(([, t]) => t), ...extra]) {
                for (let q of ['\'', '"']) {
                    let lit = jsStr(s, q)
                    assert.ok(lit[0] === q && lit[lit.length - 1] === q, `起訖引號 ${JSON.stringify(s)}`)
                    let { v, globals } = ev(lit)
                    assert.strictEqual(v, s, `往返 ${JSON.stringify(s)} ${q}`)
                    assert.deepStrictEqual(globals, [], `執行了外來程式碼 ${JSON.stringify(s)}`)
                    assert.ok(!RAW.test(lit.slice(1, -1)), `含原始危險字元 ${JSON.stringify(s)}`)
                }
            }
        })

        it('往返: 全部65536個UTF-16碼元各自(含代理字元之單獨出現)', function() {
            //每256個碼元一組, 逐組求值並逐位比對(共用一個context, 以免建立數萬個context)
            let shared = vm.createContext({})
            for (let base = 0; base < 65536; base += 256) {
                let s = ''
                for (let i = 0; i < 256; i++) {
                    s += String.fromCharCode(base + i)
                }
                let v = vm.runInContext(jsStr(s), shared)
                assert.strictEqual(v.length, s.length)
                for (let i = 0; i < 256; i++) {
                    if (v.charCodeAt(i) !== s.charCodeAt(i)) {
                        assert.fail(`碼元 U+${(base + i).toString(16)} 往返後為 U+${v.charCodeAt(i).toString(16)}`)
                    }
                }
                //單獨每個碼元亦逐一(雙引號)求值
                for (let i = 0; i < 256; i++) {
                    let c = String.fromCharCode(base + i)
                    assert.strictEqual(vm.runInContext(jsStr(c, '"'), shared), c, `U+${(base + i).toString(16)}`)
                }
            }
            assert.deepStrictEqual(Object.getOwnPropertyNames(shared), [])
        })

        it('往返: 隨機字串(固定種子, 取自含危險字元之字元池, 長度0~40)', function() {
            let pool = ['\'', '"', '\\', '\n', '\r', '\u{0}', '\u{2028}', '\u{2029}', '`', '$', '{', '}', '/', '*', 'a', 'b', '1', ' ', '\u{d800}', '\u{dc00}', '\u{d83d}', '\u{de00}', '\u{202e}', '\u{85}', '\u{7f}', '使', 'N', '(', ')', ';', 'x', 'u', '0']
            let r = rng(20261215)
            for (let n = 0; n < 3000; n++) {
                let len = Math.floor(r() * 41)
                let s = ''
                for (let i = 0; i < len; i++) {
                    s += pool[Math.floor(r() * pool.length)]
                }
                let q = r() < 0.5 ? '\'' : '"'
                let lit = jsStr(s, q)
                let { v, globals } = ev(lit)
                assert.strictEqual(v, s, `案${n} ${JSON.stringify(s)}`)
                assert.deepStrictEqual(globals, [])
                assert.ok(!RAW.test(lit.slice(1, -1)))
            }
        })

        it('不含需跳脫字元之文字原樣置於引號內(英數、底線、空白、中文、成對代理字元之emoji); 所用引號以外之引號不跳脫', function() {
            assert.strictEqual(jsStr('users'), '\'users\'')
            assert.strictEqual(jsStr('a_b c-1'), '\'a_b c-1\'')
            assert.strictEqual(jsStr('使用者表'), '\'使用者表\'')
            assert.strictEqual(jsStr('a\u{1f600}b'), '\'a\u{1f600}b\'')
            assert.strictEqual(jsStr('o"k'), '\'o"k\'')
            assert.strictEqual(jsStr('o\'k'), '\'o\\\'k\'')
            assert.strictEqual(jsStr('o"k', '"'), '"o\\"k"')
            assert.strictEqual(jsStr('o\'k', '"'), '"o\'k"')
            assert.strictEqual(jsStr(''), '\'\'')
            assert.strictEqual(jsStr('', '"'), '""')
        })

        it('跳脫之固定寫法: 反斜線、簡寫(\\n \\r \\t \\b \\f \\v)、NUL為\\x00(不用\\0以免其後數字成為八進位)、C0為\\xHH、U+2028與U+2029為\\u2028與\\u2029、單獨代理字元為\\uHHHH', function() {
            assert.strictEqual(jsStr('a\\b'), '\'a\\\\b\'')
            assert.strictEqual(jsStr('a\nb\rc\td\be\ff\u{b}g'), '\'a\\nb\\rc\\td\\be\\ff\\vg\'')
            assert.strictEqual(jsStr('\u{0}1'), '\'\\x001\'')
            assert.strictEqual(jsStr('\u{1}\u{1f}\u{7f}\u{85}'), '\'\\x01\\x1f\\x7f\\x85\'')
            assert.strictEqual(jsStr('\u{2028}\u{2029}'), '\'\\u2028\\u2029\'')
            assert.strictEqual(jsStr('\u{202e}\u{200f}'), '\'\\u202e\\u200f\'')
            assert.strictEqual(jsStr('a\u{d800}b'), '\'a\\ud800b\'')
            assert.strictEqual(jsStr('\u{dc00}\u{d800}'), '\'\\udc00\\ud800\'')
        })

        it('代理字元之邊界(字面值之寫法逐字): 成對者(U+10000、U+10FFFF與兩端之組合)原樣保留; 單獨者(高代理接高代理或BMP字元、單獨之高或低代理、碼元範圍之首尾)跳脫為\\uHHHH; 緊鄰之BMP字元(U+D7FF、U+E000)原樣', function() {
            //往返測試(上一案與全碼元案)分不出「成對原樣」與「成對各自跳脫」之差(求值後同字串), 此處逐字比對寫法
            let u = (...ns) => String.fromCharCode(...ns)
            let esc = (n) => '\\u' + n.toString(16).padStart(4, '0')
            let cases = [
                [u(0xd800, 0xdc00), u(0xd800, 0xdc00)],
                [u(0xdbff, 0xdfff), u(0xdbff, 0xdfff)],
                [u(0xd800, 0xdfff), u(0xd800, 0xdfff)],
                [u(0xdbff, 0xdc00), u(0xdbff, 0xdc00)],
                [u(0xd800, 0xdbff), esc(0xd800) + esc(0xdbff)],
                [u(0xd800, 0xe000), esc(0xd800) + u(0xe000)],
                [u(0xd7ff, 0xdc00), u(0xd7ff) + esc(0xdc00)],
                [u(0xdc00, 0xdc00), esc(0xdc00) + esc(0xdc00)],
                [u(0xdfff, 0xdfff), esc(0xdfff) + esc(0xdfff)],
                [u(0xdfff), esc(0xdfff)],
                [u(0xdc00), esc(0xdc00)],
                [u(0xdbff), esc(0xdbff)],
                [u(0xd800), esc(0xd800)],
                [u(0xd800) + 'x', esc(0xd800) + 'x'],
                ['x' + u(0xdc00), 'x' + esc(0xdc00)],
                [u(0xd7ff), u(0xd7ff)],
                [u(0xe000), u(0xe000)],
            ]
            for (let [s, exp] of cases) {
                assert.strictEqual(jsStr(s), '\'' + exp + '\'', JSON.stringify(s))
            }
        })

        it('非字串者先轉為字串(String(v)); 無法轉為字串者(如無原型之物件)拋TypeError, 由呼叫端轉為reject', function() {
            assert.strictEqual(jsStr(5), '\'5\'')
            assert.strictEqual(jsStr(null), '\'null\'')
            assert.strictEqual(jsStr(true), '\'true\'')
            assert.strictEqual(jsStr(Symbol('s')), '\'Symbol(s)\'')
            assert.strictEqual(jsStr({ toString: () => 'x\'y' }), '\'x\\\'y\'')
            assert.throws(() => jsStr(Object.create(null)), TypeError)
            let thrower = {
                toString: () => {
                    throw new TypeError('x')
                },
            }
            assert.throws(() => jsStr(thrower), TypeError)
        })
    })

    describe('jsKey、jsProp', function() {
        it('jsKey: 一律為字串字面值; __proto__為計算鍵(物件字面值內為自有屬性而非設定原型)', function() {
            assert.strictEqual(jsKey('a'), '\'a\'')
            assert.strictEqual(jsKey('a b'), '\'a b\'')
            assert.strictEqual(jsKey('__proto__'), '[\'__proto__\']')
            let o = ev('({' + jsKey('__proto__') + ': 1, ' + jsKey('constructor') + ': 2, ' + jsKey('toString') + ': 3})').v
            assert.deepStrictEqual(Object.getOwnPropertyNames(o), ['__proto__', 'constructor', 'toString'])
            //原型仍是(該context之)Object.prototype, 未被設定
            assert.strictEqual(Object.getPrototypeOf(Object.getPrototypeOf(o)), null)
            //對照: 字串寫法之__proto__為設定原型(自有屬性消失), 故須計算鍵
            let bad = ev('({\'__proto__\': {}})').v
            assert.deepStrictEqual(Object.getOwnPropertyNames(bad), [])
        })

        it('jsProp: 識別字原樣, 其餘(含__proto__)同jsKey', function() {
            assert.strictEqual(jsProp('defaultValue'), 'defaultValue')
            assert.strictEqual(jsProp('_a$1'), '_a$1')
            assert.strictEqual(jsProp('a-b'), '\'a-b\'')
            assert.strictEqual(jsProp('1a'), '\'1a\'')
            assert.strictEqual(jsProp('__proto__'), '[\'__proto__\']')
            assert.strictEqual(jsProp(5), '\'5\'')
        })
    })

    describe('jsVal、jsPlain、jsLen', function() {
        it('jsVal: 布林與有限數字為字面值, null與undefined為關鍵字, 其餘(含字串、NaN、Infinity、物件)為字串字面值', function() {
            assert.strictEqual(jsVal(true), 'true')
            assert.strictEqual(jsVal(false), 'false')
            assert.strictEqual(jsVal(0), '0')
            assert.strictEqual(jsVal(-0), '0')
            assert.strictEqual(jsVal(-1.5), '-1.5')
            assert.strictEqual(jsVal(1e21), '1e+21')
            assert.strictEqual(jsVal(null), 'null')
            assert.strictEqual(jsVal(undefined), 'undefined')
            assert.strictEqual(jsVal('a\'b'), '\'a\\\'b\'')
            assert.strictEqual(jsVal(NaN), '\'NaN\'')
            assert.strictEqual(jsVal(Infinity), '\'Infinity\'')
            assert.strictEqual(jsVal({}), '\'[object Object]\'')
        })

        it('jsPlain: 空值(null、undefined、false、0)原樣, 空字串為"", 其餘為雙引號字串字面值(true為"true")', function() {
            assert.strictEqual(jsPlain(null), 'null')
            assert.strictEqual(jsPlain(undefined), 'undefined')
            assert.strictEqual(jsPlain(false), 'false')
            assert.strictEqual(jsPlain(0), '0')
            assert.strictEqual(jsPlain(''), '""')
            assert.strictEqual(jsPlain(true), '"true"')
            assert.strictEqual(jsPlain('json settings'), '"json settings"')
            assert.strictEqual(jsPlain('a"b\'c'), '"a\\"b\'c"')
            assert.strictEqual(jsPlain(12), '"12"')
        })

        it('jsLen: 只取(純數字)之括號', function() {
            assert.strictEqual(jsLen('varchar(20)'), '(20)')
            assert.strictEqual(jsLen('int(11) unsigned'), '(11)')
            assert.strictEqual(jsLen('decimal(10,2)'), '')
            assert.strictEqual(jsLen('varchar'), '')
            assert.strictEqual(jsLen('varchar(a)'), '')
            assert.strictEqual(jsLen('varchar(1);globalThis.X=1;(2)'), '(1)')
        })
    })

    describe('jsEnum、parseEnum、isFnDefault', function() {
        it('jsEnum: ENUM(各值之字串字面值以逗號相接), 往返', function() {
            assert.strictEqual(jsEnum([]), 'ENUM()')
            assert.strictEqual(jsEnum(['a', 'b']), 'ENUM(\'a\',\'b\')')
            assert.strictEqual(jsEnum(['a', 'b'], '"'), 'ENUM("a","b")')
            let vals = DANGER.map(([, t]) => t)
            let { v } = ev('[' + jsEnum(vals).slice(5, -1) + ']')
            assert.deepStrictEqual([...v], vals)
        })

        it('parseEnum: mysql型別字串之值(單引號以\'\'、反斜線以\\表示); 不符形狀者為null', function() {
            assert.deepStrictEqual(parseEnum('ENUM(\'a\',\'b\')'), ['a', 'b'])
            assert.deepStrictEqual(parseEnum('ENUM()'), [])
            assert.deepStrictEqual(parseEnum('ENUM(\'\')'), [''])
            assert.deepStrictEqual(parseEnum('ENUM(\'\',\'\')'), ['', ''])
            assert.deepStrictEqual(parseEnum('ENUM(\'it\'\'s\')'), ['it\'s'])
            assert.deepStrictEqual(parseEnum('ENUM(\'a\\\'b\')'), ['a\'b'])
            assert.deepStrictEqual(parseEnum('ENUM(\'a\\\\b\')'), ['a\\b'])
            assert.deepStrictEqual(parseEnum('ENUM(\'a\\nb\',\'a\\0b\',\'x\\ty\')'), ['a\nb', 'a\u{0}b', 'x\ty'])
            assert.deepStrictEqual(parseEnum('ENUM(\'a,b\',\'c)d\')'), ['a,b', 'c)d'])
            assert.deepStrictEqual(parseEnum('ENUM(\'使用者\',\'a\u{1f600}\')'), ['使用者', 'a\u{1f600}'])
            for (let bad of ['ENUM(\'a', 'ENUM(\'a\' \'b\')', 'ENUM(a)', 'ENUM(\'a\',)', 'ENUM(,\'a\')', 'ENUM(\'a\')x', 'ENUM(\'a\\', 'enum(\'a\')', 'ENUM', 'ENUM(\'a\'\'', '', null, undefined, 5, {}]) {
                assert.strictEqual(parseEnum(bad), null, JSON.stringify(bad))
            }
        })

        it('parseEnum: 反斜線跳脫之各寫法(\\0 \\b \\n \\r \\t \\Z 為其控制字元, \\% 與 \\_ 保留反斜線, 其餘去反斜線); 引號未閉合者為null(嚴格為null)', function() {
            assert.deepStrictEqual(parseEnum('ENUM(\'a\\bc\')'), ['a\bc'])
            assert.deepStrictEqual(parseEnum('ENUM(\'\\0\\b\\n\\r\\t\\Z\')'), ['\0\b\n\r\t\x1a'])
            assert.deepStrictEqual(parseEnum('ENUM(\'a\\%b\',\'c\\_d\')'), ['a\\%b', 'c\\_d'])
            assert.deepStrictEqual(parseEnum('ENUM(\'a\\qb\')'), ['aqb'])
            for (let t of ['ENUM(\'a)', 'ENUM(\'a\',\'b)', 'ENUM(\'a\\\')', 'ENUM(\'a\\)']) {
                assert.strictEqual(parseEnum(t), null, t)
            }
        })

        it('isFnDefault: 識別字(可含點)加(), 完全符合才算', function() {
            for (let s of ['now()', 'uuid()', 'a.b()', 'public.now()', '_x$1()', 'A()', 'a.b.c()']) {
                assert.strictEqual(isFnDefault(s), true, s)
            }
            for (let s of ['now', 'now(1)', 'now( )', ' now()', 'now() ', 'now()\n', '()', '1a()', 'a..b()', '.a()', 'a.()', 'a()()', 'a().b()', 'a;b()', 'a b()', 'x()y', '\'x()\'', '', 5, null, undefined, {}]) {
                assert.strictEqual(isFnDefault(s), false, JSON.stringify(s))
            }
        })
    })
})
