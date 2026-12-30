import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { scan, packageOf } from './tools/depScan.mjs'


//rulebook R11: 執行期依賴與原始碼相符.
//  src/載入之外部套件皆列於package.json之dependencies, dependencies所列者皆為src/所用; src/不載入eslint

//sources, src/內全部原始碼檔(遞迴)
function sources(dir = 'src') {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
        let fp = path.join(dir, d.name)
        if (d.isDirectory()) {
            return sources(fp)
        }
        return /\.[cm]?js$/.test(d.name) ? [fp] : []
    }).sort()
}


describe('unit-deps (R11 執行期依賴)', function() {
    this.timeout(20000)

    it('掃描器自測: 各種載入寫法皆取得名稱, 無從得知載入何物者列為opaque', function() {
        let s = scan([
            'import a from "p1"',
            'import "p2/sub.mjs"',
            'export * from "@s/p3/x"',
            'export { b } from "./local.mjs"',
            'let c = require("p4").d',
            'let e = () => import("p5")',
            '//require("no1")',
            'let t = "require(\'no2\')"',
        ].join('\r\n'))
        assert.deepEqual(s.mods, ['p1', 'p2/sub.mjs', '@s/p3/x', './local.mjs', 'p4', 'p5'])
        assert.deepEqual(s.opaque, [])
        assert.deepEqual(s.mods.map(packageOf), ['p1', 'p2', '@s/p3', null, 'p4', 'p5'])
        assert.deepEqual(['fs', 'node:fs', 'fs/promises', '..', '../a', '.x'].map(packageOf), [null, null, null, null, null, '.x'])

        for (let code of ['let r = require; r("eslint")', 'module.require("eslint")', 'require(name)', 'import(name)', 'require("es" + "lint")', 'import { createRequire } from "module"', 'f(require)']) {
            assert.ok(scan(code).opaque.length > 0, code)
        }
    })

    it('src/不載入eslint; 載入之外部套件與dependencies所列者相同', function() {
        let fps = sources()
        assert.ok(fps.length >= 7, `掃描檔數: ${fps.length}`)
        let used = new Set()
        for (let fp of fps) {
            let s = scan(fs.readFileSync(fp, 'utf8'))
            assert.deepEqual(s.opaque, [], fp)
            for (let m of s.mods) {
                let p = packageOf(m)
                if (p !== null) {
                    used.add(p)
                }
            }
        }
        assert.ok(used.has('sequelize') && used.has('wsemi'), '掃描未取得確知會載入之套件')
        assert.ok(!used.has('eslint'), 'src/載入eslint')
        let deps = Object.keys(JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies)
        assert.deepEqual([...used].sort(), deps.sort())
    })
})
