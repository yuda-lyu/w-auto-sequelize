import fs from 'fs'
import path from 'path'
import assert from 'assert'
import was from '../src/WAutoSequelize.mjs'
import AutoSequelize from '../src/auto-sequelize.js'
import { exec } from './tools/modelVm.mjs'
import { patch } from './tools/diagFixture.mjs'


//rulebook R17: 寫出模型檔時, 某檔失敗不影響其餘各檔, 全部寫檔結束後才reject(其後不再有寫檔), 交出表名次序中之第一個錯誤; 同時寫檔之數有上限(16)
//以sqlite實檔跑公開介面; 完成先後以替身fs.writeFile之閘門決定, 不以延時


const LIMIT = 16
let dir = path.resolve('./test/_tmp/api-write')


//turns, 讓出事件迴圈n輪(使提早之了結有機會先被觀察到)
async function turns(n) {
    for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}


//until, 等條件成立(各步皆為事件迴圈內之工作); 逾5秒未成立即拋錯, 使呼叫端之finally還原替身(不還原者會連累其後之測試檔)
async function until(fn, what) {
    let t = Date.now()
    while (!fn()) {
        if (Date.now() - t > 5000) {
            throw new Error(`逾時未成立: ${what}`)
        }
        await turns(1)
    }
}


//start, 建立含n張表(t00、t01…)之sqlite實檔, 以閘門替身起跑WAutoSequelize: 回傳{ held, state, names, restore }
//held為已開始而尚未完成之寫檔[{ name, finish(err) }], state.v為了結結果(未了結者為null)
async function start(name, n) {
    let sub = path.join(dir, name)
    fs.mkdirSync(sub, { recursive: true })
    let db = path.join(sub, 'a.sqlite')
    let md = path.join(sub, 'models')
    let names = Array.from({ length: n }, (v, i) => `t${String(i).padStart(2, '0')}`)
    //建表次序與表名次序相反
    await exec(db, [...names].reverse().map((t) => `CREATE TABLE ${t} (id INTEGER PRIMARY KEY)`))
    let held = []
    let restore = patch(fs, 'writeFile', (fp, data, cb) => {
        let it = {
            name: path.basename(fp, '.js'),
            finish: (err = null) => {
                held.splice(held.indexOf(it), 1)
                cb(err)
            },
        }
        held.push(it)
    })
    let state = { v: null }
    was({ database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory: md }).then((v) => {
        state.v = { ok: true, v }
    }, (v) => {
        state.v = { ok: false, v }
    })
    return { held, state, names, restore }
}


describe('api-write (R17 寫檔: 全部結束後才了結、同時寫檔之上限)', function() {
    this.timeout(20000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    it('R17 某檔寫不出來(真實之fs: 該檔名已是資料夾): reject該檔之fs錯誤, 了結之時其餘各檔皆已寫出且完整', async function() {
        let sub = path.join(dir, 'real')
        let md = path.join(sub, 'models')
        fs.mkdirSync(path.join(md, 'b.js'), { recursive: true })
        let db = path.join(sub, 'a.sqlite')
        let names = ['a', 'b', 'c', 'd', 'e']
        await exec(db, names.map((t) => `CREATE TABLE ${t} (id INTEGER PRIMARY KEY)`))
        let err = null
        let sizes = null
        await was({ database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory: md }).catch((e) => {
            err = e
            //於了結之當下同步取得
            sizes = names.map((n) => fs.statSync(path.join(md, `${n}.js`))).map((s) => (s.isDirectory() ? 'dir' : s.size > 100))
        })
        assert.ok(err instanceof Error, '須reject')
        assert.strictEqual(err.code, 'EISDIR')
        assert.strictEqual(path.basename(err.path), 'b.js')
        assert.deepStrictEqual(sizes, [true, 'dir', true, true, true])
    })

    it('R17 給了已移除之eslint選項(內部選項)而某檔寫不出來: 視同沒有該選項, 以該檔之fs錯誤callback一次', async function() {
        let sub = path.join(dir, 'lint')
        let md = path.join(sub, 'models')
        fs.mkdirSync(path.join(md, 'b.js'), { recursive: true })
        let db = path.join(sub, 'a.sqlite')
        await exec(db, ['a', 'b'].map((t) => `CREATE TABLE ${t} (id INTEGER PRIMARY KEY)`))
        let calls = []
        await new Promise((resolve) => {
            let auto = new AutoSequelize(db, 'u', 'p', { dialect: 'sqlite', storage: db, directory: md, logging: false, eslint: true }, () => {}, () => true)
            auto.run((err) => {
                calls.push(err)
                resolve()
            })
        })
        await turns(5)
        assert.strictEqual(calls.length, 1)
        assert.strictEqual(calls[0] && calls[0].code, 'EISDIR')
    })

    it('R17 第一個失敗後其餘寫檔仍進行中: 尚不了結; 全部結束後才reject, 值為該錯誤', async function() {
        let c = await start('first', 3)
        try {
            await until(() => c.held.length === 3, '3個寫檔皆已開始')
            let e = Object.assign(new Error('EACCES: permission denied, open'), { code: 'EACCES' })
            c.held.find((h) => h.name === 't00').finish(e)
            await turns(20)
            assert.strictEqual(c.state.v, null, '其餘寫檔未結束即了結')
            c.held.find((h) => h.name === 't02').finish()
            await turns(20)
            assert.strictEqual(c.state.v, null, '其餘寫檔未結束即了結')
            c.held.find((h) => h.name === 't01').finish()
            await until(() => c.state.v !== null, '已了結')
            assert.deepStrictEqual([c.state.v.ok, c.state.v.v === e], [false, true])
        }
        finally {
            c.restore()
        }
    })

    it('R17 多個檔失敗: 交出表名次序中之第一個錯誤, 與完成之先後無關', async function() {
        let c = await start('multi', 4)
        try {
            await until(() => c.held.length === 4, '4個寫檔皆已開始')
            let es = {}
            for (let n of ['t03', 't01', 't02', 't00']) {
                es[n] = Object.assign(new Error(`write failed ${n}`), { code: 'ENOSPC' })
                c.held.find((h) => h.name === n).finish(n === 't00' ? null : es[n])
            }
            await until(() => c.state.v !== null, '已了結')
            assert.strictEqual(c.state.v.ok, false)
            assert.strictEqual(c.state.v.v, es.t01)
        }
        finally {
            c.restore()
        }
    })

    it('R17 同時寫檔之數恰以16為上限: 完成一個才開始下一個, 依表名次序開始, 前面之失敗不使後面之檔不寫; 全部寫完才了結', async function() {
        let c = await start('limit', LIMIT + 4)
        try {
            await until(() => c.held.length >= LIMIT, '寫檔已開始')
            await turns(20)
            assert.deepStrictEqual(c.held.map((h) => h.name), c.names.slice(0, LIMIT))
            let e = Object.assign(new Error('write failed'), { code: 'ENOSPC' })
            let seen = c.held.map((h) => h.name)
            for (let i = 0; i < c.names.length; i++) {
                assert.strictEqual(c.state.v, null)
                c.held[0].finish(i === 0 ? e : null)
                await turns(5)
                assert.ok(c.held.length <= LIMIT, `同時寫檔${c.held.length}個`)
                for (let h of c.held) {
                    if (!seen.includes(h.name)) {
                        seen.push(h.name)
                    }
                }
            }
            await until(() => c.state.v !== null, '已了結')
            assert.deepStrictEqual(seen, c.names)
            assert.deepStrictEqual([c.state.v.ok, c.state.v.v === e], [false, true])
        }
        finally {
            c.restore()
        }
    })

    it('R17 全部成功: 最後一個寫完才resolve', async function() {
        let c = await start('ok', 3)
        try {
            await until(() => c.held.length === 3, '3個寫檔皆已開始')
            c.held[2].finish()
            c.held[0].finish()
            await turns(20)
            assert.strictEqual(c.state.v, null)
            c.held[0].finish()
            await until(() => c.state.v !== null, '已了結')
            assert.strictEqual(c.state.v.ok, true)
            assert.deepStrictEqual(Object.keys(c.state.v.v.tables), c.names)
        }
        finally {
            c.restore()
        }
    })
})
