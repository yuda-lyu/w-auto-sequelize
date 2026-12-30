import fs from 'fs'
import path from 'path'
import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import was from '../src/WAutoSequelize.mjs'
import { exec } from './tools/modelVm.mjs'


//rulebook R13: 參數一律以wsemi之getOptReader讀取一次(不寫回opt), 不合者reject固定訊息(只含鍵名, 不回顯傳入之值);
//未給(含null)與空字串之database、username、password、dialect、port為need xxx; 給了而型別不符者為invalid opt.xxx: must be ...
//所有失敗(含缺驅動)皆為reject, 不同步拋錯

let dir = path.resolve('./test/_tmp/api-params')
let db = path.join(dir, 'a.sqlite')
let base = () => ({ database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory: '' })

//outcome, 以統一形狀取得結果: { state, v }; 同步拋錯者為threw(不應發生)
async function outcome(opt) {
    let p
    try {
        p = was(opt)
    }
    catch (err) {
        return { state: 'threw', v: err }
    }
    try {
        return { state: 'resolved', v: await p }
    }
    catch (err) {
        return { state: 'rejected', v: err }
    }
}


describe('api-params (R13 參數檢查: getOptReader、固定訊息、全為reject)', function() {
    //全案約數秒; 時限取20秒使「promise永不結束」類之缺陷(如reject站點被刪)於20秒內現形為紅案(而非等滿120秒, 逾變異檢查工具之單一變異時限)
    this.timeout(20000)

    before(async function() {
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
        await exec(db, ['CREATE TABLE t (id INTEGER PRIMARY KEY)'])
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })


    it('P0 全部合法之參數: resolve, 回傳tables與foreignKeys', async function() {
        let o = await outcome(base())
        assert.strictEqual(o.state, 'resolved')
        assert.deepStrictEqual(Object.keys(o.v).sort(), ['foreignKeys', 'tables'])
        assert.deepStrictEqual(Object.keys(o.v.tables), ['t'])
    })

    it('P1 opt不可讀(陣列、函數、字串、數字、布林、類別實例、已撤銷之Proxy、只有繼承屬性者): reject固定訊息, 不同步拋錯', async function() {
        let rev = Proxy.revocable({}, {})
        rev.revoke()
        class A {}
        for (let [lab, v] of [['陣列', []], ['函數', () => {}], ['字串', 'abc'], ['數字', 5], ['布林', true], ['類別實例', new A()], ['已撤銷Proxy', rev.proxy], ['只有繼承屬性', Object.create({ database: 'inh' })]]) {
            let o = await outcome(v)
            assert.strictEqual(o.state, 'rejected', lab)
            assert.strictEqual(o.v, 'invalid opt: must be a readable object', lab)
        }
    })

    it('P1 opt為undefined或null: 視為未給參數(need database); 無原型之物件與凍結之物件可讀', async function() {
        for (let v of [undefined, null]) {
            let o = await outcome(v)
            assert.strictEqual(o.state, 'rejected')
            assert.strictEqual(o.v, 'need database')
        }
        let o1 = await outcome(Object.assign(Object.create(null), base()))
        assert.strictEqual(o1.state, 'resolved')
        let o2 = await outcome(Object.freeze(base()))
        assert.strictEqual(o2.state, 'resolved')
    })

    it('P2 database、username、password、dialect、port未給、null或空字串: need xxx(port之空字串為invalid)', async function() {
        for (let k of ['database', 'username', 'password', 'dialect']) {
            for (let v of [undefined, null, '']) {
                let opt = base()
                if (v === undefined) {
                    delete opt[k]
                }
                else {
                    opt[k] = v
                }
                let o = await outcome(opt)
                assert.strictEqual(o.state, 'rejected', `${k}=${String(v)}`)
                assert.strictEqual(o.v, `need ${k}`, `${k}=${String(v)}`)
            }
        }
        for (let v of [undefined, null]) {
            let opt = base()
            if (v === undefined) {
                delete opt.port
            }
            else {
                opt.port = v
            }
            let o = await outcome(opt)
            assert.strictEqual(o.v, 'need port')
        }
    })

    it('P3 database、username、password、host、storage給了而非字串: invalid opt.<鍵>: must be a string(不回顯傳入之值)', async function() {
        let bads = [5, 0, true, false, {}, [], () => {}, Symbol('s'), 1n]
        for (let k of ['database', 'username', 'password', 'host', 'storage']) {
            for (let v of bads) {
                let opt = base()
                opt[k] = v
                let o = await outcome(opt)
                assert.strictEqual(o.state, 'rejected', `${k}=${String(typeof v)}`)
                assert.strictEqual(o.v, `invalid opt.${k}: must be a string`, `${k}=${typeof v}`)
            }
        }
    })

    it('P3 非字串之password不被轉為字串送入連線(不回顯、不連線): 數字密碼reject, 訊息不含該數字', async function() {
        let opt = base()
        opt.password = 123456789
        let o = await outcome(opt)
        assert.strictEqual(o.v, 'invalid opt.password: must be a string')
        assert.ok(!String(o.v).includes('123456789'))
    })

    it('P4 dialect不在五種之內(含大小寫不符、非字串): reject並列出可選值', async function() {
        let phrase = 'invalid opt.dialect: must be one of \'mysql\', \'mariadb\', \'sqlite\', \'postgres\', \'mssql\''
        for (let v of ['oracle', 'SQLITE', 'Sqlite', 'sqlite ', 5, true, {}, []]) {
            let opt = base()
            opt.dialect = v
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'rejected', String(v))
            assert.strictEqual(o.v, phrase, String(v))
        }
    })

    it('P5 port: 1~65535之整數與其數字字串可用(以數字傳給sequelize), 其餘(0、負數、小數、超出範圍、非數字、布林、物件、空字串)reject固定訊息', async function() {
        let phrase = 'invalid opt.port: must be an integer from 1 to 65535'
        for (let v of [1, 3306, 65535, '1', '3306', '65535']) {
            let opt = base()
            opt.port = v
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'resolved', `port=${JSON.stringify(v)}`)
        }
        for (let v of [0, -1, 1.5, 65536, 100000, NaN, Infinity, 'abc', '0', '65536', '1.5', true, false, {}, [], '']) {
            let opt = base()
            opt.port = v
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'rejected', `port=${JSON.stringify(v)}`)
            assert.strictEqual(o.v, phrase, `port=${JSON.stringify(v)}`)
        }
    })

    it('P5 port之數字字串於getOptReader轉為數字(下游sequelize取得數字, 與修前toInteger之結果相同)', function() {
        let rd = getOptReader('x', { port: '3306' })
        let v = rd.strictInt('port', null, { use: 'port' }, 'an integer from 1 to 65535')
        assert.strictEqual(v, 3306)
        assert.strictEqual(typeof v, 'number')
    })

    it('P6 directory: 未給為預設(./models, 此處不測), null與\'\'不寫檔, 其餘非字串(含0、false、NaN、0n)reject固定訊息(不回顯)', async function() {
        for (let v of [null, '']) {
            let opt = base()
            opt.directory = v
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'resolved', String(v))
        }
        for (let v of [5, true, {}, [], () => {}, 0, -0, false, NaN, 0n]) {
            let opt = base()
            opt.directory = v
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'rejected', `${typeof v} ${String(v)}`)
            assert.strictEqual(o.v, 'invalid opt.directory: must be a string')
        }
    })

    it('P6 directory、storage含NUL(路徑無效): reject固定訊息, 不回顯路徑(fs之原訊息會帶出完整路徑), 不建資料夾', async function() {
        let md = path.join(dir, 'nul-models')
        //NUL在首位者亦無效(判斷為「含」而非「首位之後」)
        for (let [k, v] of [['directory', md + '\x00x'], ['storage', db + '\x00x'], ['directory', '\x00'], ['storage', '\x00' + db], ['storage', '\x00']]) {
            let opt = base()
            opt[k] = v
            if (k === 'storage') {
                opt.directory = md
            }
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'rejected', k)
            assert.strictEqual(o.v, `invalid opt.${k}: must not contain a NUL character`, k)
            assert.ok(!fs.existsSync(md), '不建資料夾')
        }
    })

    it('P6 sqlite未給storage(以database為資料庫檔路徑)而database含NUL: reject固定訊息, 不回顯該值, 不建資料夾; storage為空字串者亦同', async function() {
        let md = path.join(dir, 'nul-models-db')
        for (let v of [db + '\x00x', '\x00' + db, '\x00']) {
            for (let ex of [{}, { storage: '' }, { storage: null }]) {
                let opt = base()
                delete opt.storage
                Object.assign(opt, ex, { database: v, directory: md })
                let o = await outcome(opt)
                assert.strictEqual(o.state, 'rejected', JSON.stringify(ex))
                assert.strictEqual(o.v, 'invalid opt.database: must not contain a NUL character', JSON.stringify(ex))
                assert.ok(!fs.existsSync(md), '不建資料夾')
            }
        }
    })

    it('P6 database不作為路徑者不受上項限制: sqlite已給storage時照常完成; 其餘方言不以此訊息拒收', async function() {
        let opt = base()
        opt.database = 'name\x00x'
        let o = await outcome(opt)
        assert.strictEqual(o.state, 'resolved', String(o.v))
        assert.deepStrictEqual(Object.keys(o.v.tables), ['t'])
        //mssql連本機不通之埠1(不外連): 走到連線才失敗, 不是參數檢查之固定訊息
        let o2 = await outcome({ database: 'name\x00x', username: 'user-9x', password: 'Zq9-pw', dialect: 'mssql', port: 1, directory: '' })
        assert.strictEqual(o2.state, 'rejected')
        assert.notStrictEqual(o2.v, 'invalid opt.database: must not contain a NUL character')
    })

    it('P7 每個鍵只讀一次(含存取子屬性), 不寫回opt: 讀取次數皆為1, opt於呼叫前後相同', async function() {
        let reads = {}
        let opt = {}
        //logging給true(為false時其後之讀取不會被短路後之寫法觸發, 讀兩次測不到), funLog給函數(診斷輸出不寫console)
        for (let [k, v] of Object.entries({ ...base(), host: 'localhost', schema: 's1', logging: true, logDetail: false, funLog: () => {} })) {
            reads[k] = 0
            Object.defineProperty(opt, k, {
                enumerable: true,
                get() {
                    reads[k]++
                    return v
                },
            })
        }
        let o = await outcome(opt)
        assert.strictEqual(o.state, 'resolved')
        for (let [k, n] of Object.entries(reads)) {
            assert.strictEqual(n, 1, `${k}被讀了${n}次`)
        }

        let plain = base()
        let snap = JSON.stringify(plain)
        let keys = Object.keys(plain)
        await outcome(plain)
        assert.strictEqual(JSON.stringify(plain), snap)
        assert.deepStrictEqual(Object.keys(plain), keys)
    })

    it('P7 讀取拋錯之存取子屬性: reject固定訊息(不洩漏拋出之訊息), 不同步拋錯', async function() {
        for (let k of ['database', 'host', 'port', 'dialect']) {
            let opt = base()
            Object.defineProperty(opt, k, {
                enumerable: true,
                get() {
                    throw new Error('SECRET-boom')
                },
            })
            let o = await outcome(opt)
            assert.notStrictEqual(o.state, 'threw', k)
            assert.strictEqual(o.state, 'rejected', k)
            assert.ok(!String(o.v).includes('SECRET-boom'), `${k}: ${o.v}`)
            assert.match(String(o.v), /^invalid opt/, k)
        }
    })

    it('P9 host未給時預設為localhost(連線目標為localhost與所給之port); 給了host者連該host', async function() {
        //以mssql連本機不通之埠1(不外連): 驅動之錯誤訊息含連線目標; host未傳給驅動(undefined)者, 驅動回報config.server為必要而非連線失敗
        let opt = { database: 'd', username: 'user-9x', password: 'Zq9-pw', dialect: 'mssql', port: 1, directory: '' }
        let o = await outcome(opt)
        assert.strictEqual(o.state, 'rejected')
        let msg = String(o.v && o.v.message ? o.v.message : o.v)
        assert.ok(msg.includes('localhost:1'), msg)
        let o2 = await outcome({ ...opt, host: '127.0.0.1' })
        assert.strictEqual(o2.state, 'rejected')
        let msg2 = String(o2.v && o2.v.message ? o2.v.message : o2.v)
        assert.ok(msg2.includes('127.0.0.1:1'), msg2)
    })

    it('P8 缺資料庫驅動(mysql、mariadb、postgres之驅動套件未安裝時sequelize同步拋錯): 以reject交出, 不同步拋錯', async function() {
        let missing = []
        for (let [d, m] of [['mysql', 'mysql2'], ['postgres', 'pg'], ['mariadb', 'mariadb'], ['mssql', 'tedious']]) {
            try {
                await import(m)
            }
            catch (e) {
                missing.push(d)
            }
        }
        if (missing.length === 0) {
            this.skip()
        }
        for (let d of missing) {
            let opt = base()
            opt.dialect = d
            let o = await outcome(opt)
            assert.strictEqual(o.state, 'rejected', d)
        }
    })

    it('P8 連不上資料庫(sqlite之storage為資料夾): reject, 不同步拋錯', async function() {
        let opt = base()
        opt.storage = dir
        opt.database = dir
        let o = await outcome(opt)
        assert.strictEqual(o.state, 'rejected')
    })
})
