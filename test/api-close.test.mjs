import fs from 'fs'
import path from 'path'
import assert from 'assert'
import crypto from 'crypto'
import Sequelize from 'sequelize'
import isFileName from 'wsemi/src/isFileName.mjs'
import was from '../src/WAutoSequelize.mjs'
import AutoSequelize from '../src/auto-sequelize.js'
import { exec } from './tools/modelVm.mjs'
import { patch } from './tools/diagFixture.mjs'


//rulebook R14: run()之callback(公開介面為promise之了結)於連線關閉完成後才呼叫; callback表示工作結束, 此時資料庫檔案不再被本套件持有(Windows上可立即刪除或移動);
//關閉之失敗不改變已確定之結果, 開檔失敗之sqlite連線(其close()永不完成, 且沒有已開啟之檔案)不等待


let dir = path.resolve('./test/_tmp/api-close')


//blockPool, 以libuv執行緒池工作佔滿各執行緒: 其後排入之sqlite3關閉工作須等它們完成, 「回呼早於關閉完成」因而必然可觀察(不以sleep, 次序由執行緒池之先進先出決定);
//回傳全部工作完成之promise, 呼叫端於案末等待之
function blockPool() {
    let n = Number(process.env.UV_THREADPOOL_SIZE) || 4
    let ps = []
    for (let i = 0; i < n; i++) {
        ps.push(new Promise((resolve) => crypto.pbkdf2('p', 's', 200000, 64, 'sha512', resolve)))
    }
    return Promise.all(ps)
}


//openStates, 該實例之各sqlite連線是否仍開啟(sqlite3之Database.open; 關閉完成後為false)
function openStates(sequelize) {
    return Object.values(sequelize.connectionManager.connections).map((c) => c.open)
}


//removeNow, 立即以unlinkSync刪除資料庫檔(不重試), 回傳'ok'或錯誤碼; Windows上檔案仍被持有時為EBUSY
function removeNow(db) {
    try {
        fs.unlinkSync(db)
        return 'ok'
    }
    catch (err) {
        return err.code
    }
}


//mkCaseDb, 於獨立資料夾建sqlite檔, 回傳{ sub, db }
async function mkCaseDb(name, sqls = ['CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)']) {
    let sub = path.join(dir, name)
    fs.mkdirSync(sub, { recursive: true })
    let db = path.join(sub, 'a.sqlite')
    await exec(db, sqls)
    return { sub, db }
}


//runBlocked, 以真實sqlite檔跑AutoSequelize.run, 於close()被呼叫時佔滿執行緒池; 於callback內(同步)記錄: 引數、連線是否仍開啟、刪除資料庫檔之結果
async function runBlocked(name, { sqls, ex = {} } = {}) {
    let { sub, db } = await mkCaseDb(name, sqls)
    let directory = ex.directory === 'models' ? path.join(sub, 'models') : ex.directory
    let auto = new AutoSequelize(db, 'u', 'p', { dialect: 'sqlite', storage: db, logging: false, ...ex, directory: directory || '' }, () => {}, (n) => isFileName(n))
    let close = auto.sequelize.close.bind(auto.sequelize)
    let blocked = null
    let closes = 0
    auto.sequelize.close = () => {
        closes++
        blocked = blockPool()
        return close()
    }
    let got = await new Promise((resolve) => {
        let calls = 0
        auto.run((err, text) => {
            calls++
            resolve({ err, text, calls, closes, open: openStates(auto.sequelize), rm: removeNow(db) })
        })
    })
    await blocked
    return { ...got, sub, db, directory }
}


//turns, 讓出事件迴圈n輪(使任何未等待關閉之回呼有機會先被呼叫)
async function turns(n) {
    for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}


//runManual, 以可控之close跑AutoSequelize.run(注入之清單查詢與描述表, 不需實檔): 回傳{ called, release, fail, done, seen }
//called為close()被呼叫之promise, release()使其回傳之promise完成, fail(e)使其拒絕, done為callback之引數陣列, seen為已收到callback之次數陣列
function runManual(auto) {
    let settle = null
    let called = new Promise((_resolve) => {
        auto.sequelize.close = () => new Promise((resolve, reject) => {
            settle = { resolve, reject }
            _resolve()
        })
    })
    let seen = []
    let done = new Promise((resolve) => {
        auto.run((...args) => {
            seen.push(args)
            resolve(args)
        })
    })
    return { called, release: () => settle.resolve(), fail: (e) => settle.reject(e), done, seen }
}


//mkStubAuto, 不連資料庫之AutoSequelize: 建表清單與描述表以替身回傳(mode: ok、list拒絕、gen產生文字時拋錯)
function mkStubAuto({ mode = 'ok', tables = ['t'], listError = null, directory = '' } = {}) {
    let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
    let auto = new AutoSequelize(seq, null, null, { dialect: 'sqlite', directory }, () => {}, (n) => isFileName(n))
    auto.queryInterface.showAllTables = () => (mode === 'list' ? Promise.reject(listError || new Error('list boom')) : Promise.resolve(tables))
    let type = mode === 'gen' ? Object.create(null) : 'INTEGER'
    auto.queryInterface.describeTable = () => Promise.resolve({ c: { type, allowNull: true, defaultValue: null, primaryKey: false } })
    seq.query = () => Promise.resolve([])
    return auto
}


describe('api-close (R14 callback於連線關閉完成後才呼叫)', function() {
    //各案為毫秒至數秒(執行緒池工作約數百毫秒); 時限取20秒使「callback永不呼叫」之缺陷現形為紅案
    this.timeout(20000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })


    describe('C1 真實sqlite檔: callback內資料庫檔已可刪除(連線已關閉)', function() {

        it('C1 成功(不寫檔): callback(false, text)時連線已關閉, 同步刪除資料庫檔成功', async function() {
            let r = await runBlocked('ok')
            assert.strictEqual(r.err, false)
            assert.strictEqual(typeof r.text.t, 'string')
            assert.deepStrictEqual(r.open, [false])
            assert.strictEqual(r.rm, 'ok')
            assert.deepStrictEqual([r.calls, r.closes], [1, 1])
        })

        it('C1 成功(寫出模型檔): callback()時連線已關閉、檔案已寫出, 同步刪除資料庫檔成功', async function() {
            let r = await runBlocked('write', { ex: { directory: 'models' } })
            assert.ok(!r.err, String(r.err))
            assert.deepStrictEqual(r.open, [false])
            assert.strictEqual(r.rm, 'ok')
            assert.deepStrictEqual(fs.readdirSync(r.directory), ['t.js'])
            assert.deepStrictEqual([r.calls, r.closes], [1, 1])
        })

        it('C1 描述表失敗(表名含反引號, 第三方限制): callback(err)時連線已關閉, 同步刪除資料庫檔成功', async function() {
            let r = await runBlocked('describe', { sqls: ['CREATE TABLE "a`b" (id INTEGER PRIMARY KEY)'] })
            assert.ok(r.err instanceof Error, String(r.err))
            assert.strictEqual(r.text, undefined)
            assert.deepStrictEqual(r.open, [false])
            assert.strictEqual(r.rm, 'ok')
            assert.deepStrictEqual([r.calls, r.closes], [1, 1])
        })

        it('C1 產生模型文字時拋錯(additional之值無法轉為字串): callback(e)時連線已關閉, 同步刪除資料庫檔成功', async function() {
            let r = await runBlocked('gen', { ex: { additional: { x: Object.create(null) } } })
            assert.ok(r.err instanceof TypeError, String(r.err))
            assert.strictEqual(r.text, undefined)
            assert.deepStrictEqual(r.open, [false])
            assert.strictEqual(r.rm, 'ok')
            assert.deepStrictEqual([r.calls, r.closes], [1, 1])
        })

        it('C1 寫檔前之表名檢查不合(FixedMsg): callback(err)時連線已關閉, 同步刪除資料庫檔成功, 不建資料夾', async function() {
            let r = await runBlocked('badname', { sqls: ['CREATE TABLE "a/b" (id INTEGER PRIMARY KEY)'], ex: { directory: 'models' } })
            assert.ok(r.err instanceof AutoSequelize.FixedMsg, String(r.err))
            assert.deepStrictEqual(r.open, [false])
            assert.strictEqual(r.rm, 'ok')
            assert.ok(!fs.existsSync(r.directory))
            assert.deepStrictEqual([r.calls, r.closes], [1, 1])
        })

        it('C1 資料庫沒有表(不寫檔與寫檔兩種, 寫檔者其callback不經任何非同步寫檔): callback時連線已關閉, 同步刪除資料庫檔成功', async function() {
            for (let [name, ex] of [['empty', {}], ['empty-write', { directory: 'models' }]]) {
                let r = await runBlocked(name, { sqls: ['SELECT 1'], ex })
                assert.ok(!r.err, `${name}: ${r.err}`)
                assert.deepStrictEqual(r.open, [false], name)
                assert.strictEqual(r.rm, 'ok', name)
            }
        })

        it('C1 寫出型別定義檔(內部類別之typescript選項, 公開介面未轉傳): 連線關閉後寫出db.d.ts、db.tables.ts與各表檔, 同步刪除資料庫檔成功', async function() {
            let r = await runBlocked('ts', { ex: { directory: 'models', typescript: true } })
            assert.ok(!r.err, String(r.err))
            assert.deepStrictEqual(r.open, [false])
            assert.strictEqual(r.rm, 'ok')
            assert.deepStrictEqual(fs.readdirSync(r.directory).sort(), ['db.d.ts', 'db.tables.ts', 't.ts'])
            assert.ok(fs.readFileSync(path.join(r.directory, 'db.d.ts'), 'utf8').includes('export interface tAttribute'))
            assert.ok(fs.readFileSync(path.join(r.directory, 'db.tables.ts'), 'utf8').includes('t:def.tModel'))
        })

        it('C1 公開介面WAutoSequelize: promise之resolve與reject時資料庫檔皆已可刪除', async function() {
            let orig = Sequelize.prototype.close
            let blocked = []
            let restore = patch(Sequelize.prototype, 'close', function() {
                blocked.push(blockPool())
                return orig.call(this)
            })
            try {
                for (let [name, sqls, ok] of [['pub-ok', undefined, true], ['pub-fail', ['CREATE TABLE "a`b" (id INTEGER PRIMARY KEY)'], false]]) {
                    let { sub, db } = await mkCaseDb(name, sqls)
                    let opt = { database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory: path.join(sub, 'models') }
                    let state = await was(opt).then(() => 'resolved', () => 'rejected')
                    let rm = removeNow(db)
                    assert.strictEqual(state, ok ? 'resolved' : 'rejected', name)
                    assert.strictEqual(rm, 'ok', name)
                }
                assert.strictEqual(blocked.length, 2)
            }
            finally {
                restore()
                await Promise.all(blocked)
            }
        })

    })


    describe('C2 可控之close: callback晚於關閉完成', function() {

        it('C2 三條路徑(成功、清單失敗、產生文字拋錯): close()之promise未了結前callback不被呼叫, 了結後恰呼叫一次', async function() {
            for (let mode of ['ok', 'list', 'gen']) {
                let m = runManual(mkStubAuto({ mode }))
                await m.called
                await turns(3)
                assert.strictEqual(m.seen.length, 0, `${mode}: 關閉未完成即呼叫callback`)
                m.release()
                let [err, text] = await m.done
                await turns(3)
                assert.strictEqual(m.seen.length, 1, mode)
                if (mode === 'ok') {
                    assert.strictEqual(err, false)
                    assert.strictEqual(typeof text.t, 'string')
                }
                else {
                    assert.ok(err instanceof Error, mode)
                    assert.strictEqual(text, undefined, mode)
                }
            }
        })

        it('C2 寫檔路徑: close()未了結前不寫出任何檔也不呼叫callback, 了結後寫檔並呼叫', async function() {
            let md = path.join(dir, 'manual-write')
            let m = runManual(mkStubAuto({ directory: md }))
            await m.called
            await turns(3)
            assert.strictEqual(m.seen.length, 0)
            assert.ok(!fs.existsSync(md))
            m.release()
            let [err] = await m.done
            assert.ok(!err, String(err))
            assert.deepStrictEqual(fs.readdirSync(md), ['t.js'])
            assert.strictEqual(m.seen.length, 1)
        })

        it('C2 關閉於延後才失敗(promise拒絕): 仍等到了結後才呼叫, 結果不變(成功仍回傳文字、失敗仍為先發生之錯誤)', async function() {
            for (let mode of ['ok', 'list']) {
                let boom = new Error('list boom')
                let m = runManual(mkStubAuto({ mode, listError: boom }))
                await m.called
                await turns(3)
                assert.strictEqual(m.seen.length, 0, mode)
                m.fail(new Error('close boom'))
                let [err, text] = await m.done
                await turns(3)
                assert.strictEqual(m.seen.length, 1, mode)
                if (mode === 'ok') {
                    assert.strictEqual(err, false)
                    assert.strictEqual(typeof text.t, 'string')
                }
                else {
                    assert.strictEqual(err, boom)
                }
            }
        })

        it('C2 非sqlite方言之連線錯誤(其他連線可能仍開啟): 仍等關閉完成', async function() {
            let listError = new Sequelize.ConnectionError(new Error('conn boom'))
            let auto = mkStubAuto({ mode: 'list', listError })
            auto.sequelize.options.dialect = 'mariadb'
            let m = runManual(auto)
            await m.called
            await turns(3)
            assert.strictEqual(m.seen.length, 0)
            m.release()
            let [err] = await m.done
            assert.strictEqual(err, listError)
        })

        it('C2 sqlite之開檔失敗(ConnectionError): 不呼叫close()(其close()永不完成), 直接呼叫callback', async function() {
            let listError = new Sequelize.ConnectionError(new Error('SQLITE_CANTOPEN: unable to open database file'))
            let m = runManual(mkStubAuto({ mode: 'list', listError }))
            let closes = 0
            m.called.then(() => {
                closes++
            })
            let [err] = await m.done
            await turns(3)
            assert.strictEqual(err, listError)
            assert.strictEqual(m.seen.length, 1)
            assert.strictEqual(closes, 0)
        })

    })


    describe('C3 真實驅動之開檔失敗: 不懸置', function() {

        it('C3 storage為資料夾(SQLITE_CANTOPEN): callback(SequelizeConnectionError)照常被呼叫, 不呼叫close()(R14); 公開介面reject', async function() {
            let bad = path.join(dir, 'isdir')
            fs.mkdirSync(bad, { recursive: true })
            let auto = new AutoSequelize(bad, 'u', 'p', { dialect: 'sqlite', storage: bad, logging: false, directory: '' }, () => {}, (n) => isFileName(n))
            let close = auto.sequelize.close.bind(auto.sequelize)
            let closes = 0
            auto.sequelize.close = () => {
                closes++
                return close()
            }
            let err = await new Promise((resolve) => auto.run((e) => resolve(e)))
            assert.strictEqual(err.name, 'SequelizeConnectionError')
            assert.strictEqual(closes, 0)

            let state = await was({ database: bad, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: bad, directory: '' })
                .then(() => 'resolved', (e) => e.name)
            assert.strictEqual(state, 'SequelizeConnectionError')
        })

    })

})
