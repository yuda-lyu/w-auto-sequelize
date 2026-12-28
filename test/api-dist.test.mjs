import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { execFile } from 'child_process'
import { createRequire } from 'module'
import was from '../src/WAutoSequelize.mjs'
import { exec, loadModel, qi, qs } from './tools/modelVm.mjs'
import { DANGER } from './tools/dangerStrs.mjs'


//rulebook R12: 經package.json之main(dist, UMD)使用時, 寫入模型檔之外來文字須與經src使用時逐位元組相同
//字串字面值之跳脫規則取自wsemi之cvJsStr、cvJsKey(ESM檔), src/js-str.js為CommonJS, 以require取其default; 經rollup之commonjs外掛內嵌至UMD後,
//該require之回傳形狀若與Node不同(例如外掛攤平default), 函式會取不到而於首次使用時拋錯, 只跑src之測試看不出, 故以本檔實際建置並載入dist驗證
//作法: 以toolg/gDistRollup.mjs原檔之設定只換輸出夾, 由目前src建置至test/_tmp/api-dist/dist(不寫repo之dist), 以子行程於專案根目錄執行(同發布時之cwd)
//另以package.json之main所指之檔(已建置之入口, 使用端實際載入者)對sqlite實檔做一次最小之實跑
//兩種輸入: ①sqlite實檔(危險字串之欄名、預設值、外鍵目標、表名; 含__proto__) ②孤立代理(sqlite不能存, 以SQLiteQueryInterface原型注入描述, 測後還原)


let fd = './test/_tmp/api-dist'
let fdDist = `${fd}/dist`
let fpBundle = `${fdDist}/w-auto-sequelize.umd.js`


//own, 設定自有屬性(__proto__亦為自有)
let own = (o, k, v) => {
    Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
}
let col = (type, extra = {}) => ({ type, allowNull: true, defaultValue: null, primaryKey: false, ...extra })


//buildDist, 複製gDistRollup.mjs並只把fdTar換成暫存夾後, 以子行程於專案根目錄執行
let buildDist = () => {
    let c = fs.readFileSync('./toolg/gDistRollup.mjs', 'utf8')
    let from = `let fdTar = './dist'`
    assert.strictEqual(c.split(from).length - 1, 1, `toolg/gDistRollup.mjs須恰有一處[${from}]供替換輸出夾`)
    c = c.replace(from, `let fdTar = '${fdDist}'`)
    let fpGen = `${fd}/gDistRollup.mjs`
    fs.writeFileSync(fpGen, c, 'utf8')
    return new Promise((resolve, reject) => {
        execFile(process.execPath, [fpGen], { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
            if (err) {
                reject(new Error(`build dist failed: ${err.message}\n${stderr}`))
                return
            }
            resolve(stdout)
        })
    })
}


//readDir, 夾內各檔之內容(檔名 → Buffer)
let readDir = (d) => {
    let m = {}
    if (fs.existsSync(d)) {
        for (let f of fs.readdirSync(d).sort()) {
            m[f] = fs.readFileSync(path.join(d, f))
        }
    }
    return m
}


//runBoth, 以src與dist各自於同一資料庫產出模型檔, 回傳{ s, d }: 各為{ state, res, files }
async function runBoth(db, name, wasDist) {
    let out = {}
    for (let [k, fn] of [['s', was], ['d', wasDist]]) {
        let md = path.join(fd, `${name}-${k}`)
        let state = 'resolved'
        let res = null
        try {
            res = await fn({ database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory: md })
        }
        catch (err) {
            state = `rejected:${typeof err === 'string' ? err : String(err && err.message)}`
        }
        out[k] = { state, res, files: readDir(md) }
    }
    return out
}


//same, 兩者之狀態、回傳值、檔名清單與每檔之位元組皆相同
function same(o, what) {
    assert.strictEqual(o.d.state, o.s.state, `${what}: 狀態`)
    assert.strictEqual(JSON.stringify(o.d.res), JSON.stringify(o.s.res), `${what}: 回傳值`)
    assert.deepStrictEqual(Object.keys(o.d.files), Object.keys(o.s.files), `${what}: 檔名清單`)
    for (let f of Object.keys(o.s.files)) {
        assert.ok(o.d.files[f].equals(o.s.files[f]), `${what}: ${f}之內容不同`)
    }
}


describe('api-dist (R12 經main使用之dist)', function() {
    this.timeout(180000)

    let wasDist = null

    before(async function() {
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        fs.mkdirSync(fdDist, { recursive: true })
        await buildDist()
        assert.ok(fs.existsSync(fpBundle), '未建出dist')
        //由暫存夾以require載入(相依之sequelize等沿上層node_modules解析, 與src同一份)
        let req = createRequire(path.resolve(fd, 'index.js'))
        let m = req(`./dist/w-auto-sequelize.umd.js`)
        wasDist = typeof m === 'function' ? m : m.default
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    it('建出之dist可載入為函式, 且不含rollup動態require之樁', function() {
        assert.strictEqual(typeof wasDist, 'function')
        let code = fs.readFileSync(fpBundle, 'utf8')
        assert.ok(code.length > 0)
        assert.strictEqual(code.indexOf('Could not dynamically require'), -1)
    })

    it('package.json之main(已建置之入口): 可載入為函式, 對一張表之sqlite實檔resolve, 寫出之模型檔可載入且表名與欄名正確', async function() {
        let fpMain = path.resolve(JSON.parse(fs.readFileSync('./package.json', 'utf8')).main)
        let m = createRequire(import.meta.url)(fpMain)
        let fn = typeof m === 'function' ? m : m.default
        assert.strictEqual(typeof fn, 'function')

        let md = path.resolve(fd, 'main')
        fs.mkdirSync(md, { recursive: true })
        let db = path.join(md, 'a.sqlite')
        await exec(db, ['CREATE TABLE t (id INTEGER PRIMARY KEY, name VARCHAR(20))'])
        let directory = path.join(md, 'models')
        let r = await fn({ database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory })
        assert.deepStrictEqual(Object.keys(r).sort(), ['foreignKeys', 'tables'])
        assert.deepStrictEqual(Object.keys(r.tables), ['t'])
        assert.deepStrictEqual(Object.keys(r.tables.t), ['id', 'name'])
        assert.deepStrictEqual(fs.readdirSync(directory), ['t.js'])
        let mt = loadModel(fs.readFileSync(path.join(directory, 't.js'), 'utf8'))
        assert.ok(mt.ok, String(mt.err && mt.err.message))
        assert.strictEqual(mt.name, 't')
        assert.strictEqual(mt.opts.tableName, 't')
        assert.strictEqual(mt.attrs.id.primaryKey, true)
        assert.strictEqual(mt.attrs.name.type, 'DataTypes.STRING(20)')
    })

    it('sqlite實檔: 危險字串之欄名、預設值與外鍵目標、表名(含__proto__)經dist與經src產出之模型檔逐位元組相同, 且vm載入後與原文逐字相同', async function() {
        let md = path.resolve(fd, 'sq')
        fs.mkdirSync(md, { recursive: true })
        let db = path.join(md, 'a.sqlite')
        //欄名: 語料(sqlite之識別字不分大小寫, 以小寫去重), 預設值同欄名; __proto__為欄名者不入(第三方sequelize之sqlite describeTable以result[name]=desc組結果而改了原型, 整批reject, 見規則帳本R12已知限制①; 其以描述表注入者見下一案);
        //表名: __proto__與含引號者; 外鍵目標: 表p之含引號欄名
        let seen = new Set()
        let strs = []
        for (let [, s] of DANGER) {
            if (s !== '' && s !== '__proto__' && !seen.has(s.toLowerCase())) {
                seen.add(s.toLowerCase())
                strs.push(s)
            }
        }
        let sqls = [
            `CREATE TABLE p (${qi('o\'k')} TEXT PRIMARY KEY)`,
            `CREATE TABLE t (id INTEGER PRIMARY KEY, ${strs.map((s) => `${qi(s)} TEXT DEFAULT ${qs(s)}`).join(', ')}, ref TEXT REFERENCES p(${qi('o\'k')}))`,
            `CREATE TABLE ${qi('__proto__')} (id INTEGER PRIMARY KEY, c TEXT)`,
            `CREATE TABLE ${qi('o\'k')} (id INTEGER PRIMARY KEY, c TEXT)`,
        ]
        await exec(db, sqls)
        let o = await runBoth(db, 'sq', wasDist)
        assert.strictEqual(o.s.state, 'resolved', o.s.state)
        assert.deepStrictEqual(Object.keys(o.s.files).sort(), ['__proto__.js', 'o\'k.js', 'p.js', 't.js'], '應寫出4個模型檔')
        same(o, 'sqlite')
        //vm載入dist產出者: 欄名為自有鍵且與原文逐字相同, 預設值逐字相同
        let m = loadModel(o.d.files['t.js'].toString('utf8'))
        assert.ok(m.ok, `載入失敗: ${m.err && m.err.message}`)
        assert.deepStrictEqual(m.newGlobals, [])
        for (let s of strs) {
            let pd = Object.getOwnPropertyDescriptor(m.attrs, s)
            assert.ok(pd, `缺欄名 ${JSON.stringify(s)}`)
            assert.strictEqual(pd.value.defaultValue, s, `預設值 ${JSON.stringify(s)}`)
        }
        //外鍵目標(表p之含引號欄名)逐字相同
        let pd = Object.getOwnPropertyDescriptor(m.attrs, 'ref')
        assert.ok(pd && pd.value.references, '缺ref之references')
        assert.strictEqual(pd.value.references.key, 'o\'k', '外鍵目標欄逐字相同')
        assert.strictEqual(pd.value.references.model, 'p', '外鍵目標表')
        let mp = loadModel(o.d.files['__proto__.js'].toString('utf8'))
        assert.ok(mp.ok)
        assert.strictEqual(mp.name, '__proto__', '表名逐字相同')
        let mo = loadModel(o.d.files['o\'k.js'].toString('utf8'))
        assert.ok(mo.ok)
        assert.strictEqual(mo.name, 'o\'k', '表名逐字相同')
    })

    it('孤立代理(sqlite不能存, 以原型注入描述): 欄名、預設值、註解、型別字串經dist與經src逐位元組相同, 單獨之代理字元以跳脫寫出而非原始字元, __proto__為自有鍵; 表名含孤立代理者兩者皆以固定訊息拒收且不寫檔', async function() {
        let { SQLiteQueryInterface } = createRequire(import.meta.url)('sequelize/lib/dialects/sqlite/query-interface')
        let proto = SQLiteQueryInterface.prototype
        let backup = { showAllTables: proto.showAllTables, describeTable: proto.describeTable }
        let md = path.resolve(fd, 'lone')
        fs.mkdirSync(md, { recursive: true })
        let db = path.join(md, 'a.sqlite')
        await exec(db, ['CREATE TABLE p (a TEXT)', 'CREATE TABLE t (id INTEGER PRIMARY KEY)'])
        let loneH = 'a' + String.fromCharCode(0xd800) + 'b'
        let loneL = 'a' + String.fromCharCode(0xdc00)
        let tables = ['p', 't']
        let desc = {}
        let names = ['__proto__', loneH, loneL, String.fromCharCode(0xd83d), 'a\u{1f600}b', 'o\'k', 'a\u{0}b']
        try {
            let t = {}
            own(t, 'id', col('INTEGER', { allowNull: false, primaryKey: true }))
            names.forEach((s, i) => {
                own(t, s, col('TEXT', { defaultValue: s, comment: s }))
                own(t, `ty${i}`, col(s))
            })
            own(desc, 'p', { a: col('TEXT') })
            own(desc, 't', t)
            proto.showAllTables = async () => tables
            proto.describeTable = async (name) => desc[name]
            let o = await runBoth(db, 'lone', wasDist)
            assert.strictEqual(o.s.state, 'resolved', o.s.state)
            same(o, '孤立代理')
            let code = o.d.files['t.js'].toString('utf8')
            //原始字元不得出現於檔內(單獨之代理字元以UTF-8寫出會變為U+FFFD)
            // eslint-disable-next-line no-control-regex
            assert.ok(!/[\u{0}-\u{8}\u{b}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}\u{fffd}]/u.test(code), '模型檔含原始控制字元或U+FFFD')
            let m = loadModel(code)
            assert.ok(m.ok, `載入失敗: ${m.err && m.err.message}`)
            for (let s of names) {
                let pd = Object.getOwnPropertyDescriptor(m.attrs, s)
                assert.ok(pd && pd.enumerable, `缺欄名 ${JSON.stringify(s)}`)
                assert.strictEqual(pd.value.defaultValue, s, `預設值 ${JSON.stringify(s)}`)
                assert.strictEqual(pd.value.comment, s, `註解 ${JSON.stringify(s)}`)
            }
            //表名含孤立代理: 整批拒收(固定訊息), 不寫任何檔
            tables = ['p', loneH]
            own(desc, loneH, { a: col('TEXT') })
            let r = await runBoth(db, 'lone-rej', wasDist)
            assert.ok(r.s.state.startsWith('rejected:invalid table name'), r.s.state)
            assert.strictEqual(r.d.state, r.s.state)
            assert.deepStrictEqual(Object.keys(r.s.files), [])
            assert.deepStrictEqual(Object.keys(r.d.files), [])
        }
        finally {
            proto.showAllTables = backup.showAllTables
            proto.describeTable = backup.describeTable
        }
        assert.strictEqual(proto.showAllTables, backup.showAllTables)
        assert.strictEqual(proto.describeTable, backup.describeTable)
    })
})
