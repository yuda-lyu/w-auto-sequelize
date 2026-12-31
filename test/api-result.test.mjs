import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { createRequire } from 'module'
import Sequelize from 'sequelize'
import was from '../src/WAutoSequelize.mjs'
import { exec, gen, qi } from './tools/modelVm.mjs'
import { patch, outcome, countClose } from './tools/diagFixture.mjs'


//rulebook R16、R18、R15: 以sqlite實檔跑公開介面WAutoSequelize, 斷言模型檔之主鍵與外鍵、結果之次序、同名表之拒絕
//  R16 主鍵以欄位描述為準, 兼為外鍵者同時寫出primaryKey與references; 外鍵省略目標欄者依sqlite之定義取父表主鍵; 欄名不以內容判斷有無
//  R18 tables、foreignKeys依表名之字碼次序(整數形狀之表名依JavaScript物件之規則排在最前); 欄位維持資料庫內之次序
//  R15 建表清單內有同名而分屬不同schema之表者reject(其餘方言之形狀見unit-modelfile之U13)


let dir = path.resolve('./test/_tmp/api-result')
let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
let sub = (name) => path.join(dir, name)


//keysOf, 模型檔各欄之主鍵與外鍵: { 欄名: [是否primaryKey, 外鍵目標'表.欄'或null] }
function keysOf(m) {
    assert.ok(m.ok, `載入失敗: ${m.err && m.err.message}`)
    return Object.fromEntries(m.keys.map((k) => {
        let a = m.attrs[k]
        return [k, [a.primaryKey === true, a.references ? `${a.references.model}.${a.references.key}` : null]]
    }))
}


//run, 依sqls建sqlite實檔並產出模型檔, 斷言成功; 另斷言模型檔內每一個references皆為{ model, key }物件(每欄至多一個, 無字串形式)
async function run(name, sqls) {
    let g = await gen(sub(name), sqls)
    assert.strictEqual(g.state, 'resolved', String(g.rej && g.rej.message ? g.rej.message : g.rej))
    for (let f of g.files) {
        let code = fs.readFileSync(path.join(g.md, f), 'utf8')
        assert.ok(!code.includes('[object Object]'), `${f}含[object Object]`)
        assert.strictEqual(code.split('references:').length, code.split('references: {').length, `${f}之references須為物件`)
        let refs = Object.values(keysOf(g.models[f])).filter(([, r]) => r !== null).length
        assert.strictEqual(code.split('references:').length - 1, refs, `${f}之references每欄至多一個`)
    }
    return g
}


describe('api-result (R16 主鍵與外鍵、R18 結果之次序、R15 同名表)', function() {
    this.timeout(20000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })


    describe('R16 主鍵兼為外鍵之欄', function() {
        let SQLS = [
            'CREATE TABLE p (id INTEGER PRIMARY KEY, v TEXT)',
            'CREATE TABLE q (id INTEGER PRIMARY KEY)',
            'CREATE TABLE c (id INTEGER PRIMARY KEY REFERENCES p(id), v TEXT)',
            'CREATE TABLE j (a INTEGER NOT NULL REFERENCES p(id), b INTEGER NOT NULL REFERENCES q(id), n INTEGER NOT NULL, r INTEGER REFERENCES p(id), PRIMARY KEY (a, b, n))',
        ]

        it('R16 單一主鍵與複合主鍵: 兼為外鍵者同時有primaryKey與references; 不是主鍵之外鍵欄只有references', async function() {
            let g = await run('pkfk', SQLS)
            assert.deepStrictEqual(keysOf(g.models['c.js']), { id: [true, 'p.id'], v: [false, null] })
            assert.deepStrictEqual(keysOf(g.models['j.js']), { a: [true, 'p.id'], b: [true, 'q.id'], n: [true, null], r: [false, 'p.id'] })
        })

        it('R16 以真實之sequelize載入模型檔: 主鍵欄與資料庫相同, 不另加id欄, 以主鍵可讀回寫入之列', async function() {
            let g = await run('pkfk-seq', [...SQLS, 'INSERT INTO p VALUES (1, \'x\')', 'INSERT INTO q VALUES (2)', 'INSERT INTO j VALUES (1, 2, 3, 1)', 'INSERT INTO c VALUES (1, \'cv\')'])
            let req = createRequire(import.meta.url)
            let seq = new Sequelize({ dialect: 'sqlite', storage: g.db, logging: false, define: { timestamps: false } })
            try {
                let load = (f) => req(path.join(g.md, f))(seq, Sequelize.DataTypes)
                let J = load('j.js')
                let C = load('c.js')
                assert.deepStrictEqual(J.primaryKeyAttributes, ['a', 'b', 'n'])
                assert.deepStrictEqual(Object.keys(J.rawAttributes), ['a', 'b', 'n', 'r'])
                assert.deepStrictEqual(C.primaryKeyAttributes, ['id'])
                let row = await C.findByPk(1)
                assert.strictEqual(row.v, 'cv')
                assert.strictEqual((await J.findOne({ where: { a: 1, b: 2, n: 3 } })).r, 1)
            }
            finally {
                await seq.close()
            }
        })
    })


    describe('R16 外鍵省略目標欄(REFERENCES 父表)', function() {

        it('R16 單欄: 目標欄為父表之主鍵, 模型檔有references, 回傳之foreignKeys與明寫目標欄者相同', async function() {
            let g = await run('omit1', ['CREATE TABLE p (v TEXT, pid INTEGER PRIMARY KEY)', 'CREATE TABLE c (id INTEGER PRIMARY KEY, x INTEGER REFERENCES p)'])
            let h = await run('omit1x', ['CREATE TABLE p (v TEXT, pid INTEGER PRIMARY KEY)', 'CREATE TABLE c (id INTEGER PRIMARY KEY, x INTEGER REFERENCES p(pid))'])
            assert.deepStrictEqual(keysOf(g.models['c.js']), { id: [true, null], x: [false, 'p.pid'] })
            assert.strictEqual(g.res.foreignKeys.c.x.target_column, 'pid')
            assert.strictEqual(g.res.foreignKeys.c.x.isForeignKey, true)
            assert.deepStrictEqual(g.res.foreignKeys, h.res.foreignKeys)
            assert.strictEqual(fs.readFileSync(path.join(g.md, 'c.js'), 'utf8'), fs.readFileSync(path.join(h.md, 'c.js'), 'utf8'))
        })

        it('R16 複合: 依父表主鍵宣告之次序(不是欄位次序)逐欄對應; 同表另有欄數不符之外鍵者各自判定', async function() {
            let g = await run('omit2', [
                'CREATE TABLE p (x INTEGER, y INTEGER, z TEXT, PRIMARY KEY (y, x))',
                'CREATE TABLE c (id INTEGER PRIMARY KEY, m INTEGER, n INTEGER, k INTEGER REFERENCES p, FOREIGN KEY (m, n) REFERENCES p)',
            ])
            assert.deepStrictEqual(keysOf(g.models['c.js']), { id: [true, null], m: [false, 'p.y'], n: [false, 'p.x'], k: [false, null] })
            //欄數不符者: 目標欄維持為null, 不標為外鍵
            assert.strictEqual(g.res.foreignKeys.c.k.target_column, null)
            assert.ok(!hasOwn(g.res.foreignKeys.c.k, 'isForeignKey'))
        })

        it('R16 父表不存在或沒有主鍵(sqlite亦視為無效之外鍵): 照常完成, 該欄不寫出references', async function() {
            let g = await run('omit3', ['CREATE TABLE nopk (v TEXT)', 'CREATE TABLE c (id INTEGER PRIMARY KEY, a INTEGER REFERENCES nopk, b INTEGER REFERENCES gone, d INTEGER REFERENCES gone(id))'])
            //明寫目標欄者不查父表, 依宣告寫出
            assert.deepStrictEqual(keysOf(g.models['c.js']), { id: [true, null], a: [false, null], b: [false, null], d: [false, 'gone.id'] })
            assert.deepStrictEqual([g.res.foreignKeys.c.a.target_column, g.res.foreignKeys.c.b.target_column], [null, null])
        })

        it('R16 參照自身之表、父表名大小寫與宣告不同: 目標表為外鍵宣告之文字, 目標欄為父表主鍵', async function() {
            let g = await run('omit4', ['CREATE TABLE Par (Pid INTEGER PRIMARY KEY, up INTEGER REFERENCES Par)', 'CREATE TABLE c (id INTEGER PRIMARY KEY, x INTEGER REFERENCES PAR)'])
            assert.deepStrictEqual(keysOf(g.models['Par.js']), { Pid: [true, null], up: [false, 'Par.Pid'] })
            assert.deepStrictEqual(keysOf(g.models['c.js']), { id: [true, null], x: [false, 'PAR.Pid'] })
        })

        //infoOf, 執行fn期間記錄各表之PRAGMA table_xinfo查詢(本套件所發者; describeTable所發者為大寫且帶反引號); fail為真時第一次即失敗(外鍵查詢先於描述表, 第一次必為查父表)
        async function infoOf(fn, fail = false) {
            let qs = []
            let orig = Sequelize.prototype.query
            let restore = patch(Sequelize.prototype, 'query', function(sql, ...rest) {
                let m = typeof sql === 'string' ? /^PRAGMA table_xinfo\((.*)\);$/.exec(sql) : null
                if (m) {
                    qs.push(m[1])
                    if (fail) {
                        return Promise.reject(Object.assign(new Error('SQLITE_BUSY: database is locked'), { code: 'SQLITE_BUSY' }))
                    }
                }
                return orig.call(this, sql, ...rest)
            })
            try {
                return { r: await fn(), qs: qs.sort() }
            }
            finally {
                restore()
            }
        }

        it('R16 只為省略目標欄之外鍵查父表: 同一表內多個外鍵省略同一父表者只查一次, 已寫明目標欄者不查', async function() {
            let sqls = (t) => ['CREATE TABLE p (id INTEGER PRIMARY KEY)', 'CREATE TABLE q (id INTEGER PRIMARY KEY)', `CREATE TABLE c (id INTEGER PRIMARY KEY, x INTEGER REFERENCES p${t}, y INTEGER REFERENCES p${t}, z INTEGER REFERENCES q(id))`]
            //各表描述時各查自身一次(還原預設值), 其餘為查父表
            let g = await infoOf(() => run('omit5', sqls('(id)')))
            assert.deepStrictEqual(g.qs, ['c', 'p', 'q'])
            let h = await infoOf(() => run('omit6', sqls('')))
            assert.deepStrictEqual(h.qs, ['c', 'p', 'p', 'q'])
            assert.deepStrictEqual(h.r.res.foreignKeys, g.r.res.foreignKeys)
        })

        it('R16 查父表失敗: 視為外鍵查詢失敗, reject該錯誤, 不寫出任何檔案', async function() {
            let { r: g, qs } = await infoOf(() => gen(sub('omit7'), ['CREATE TABLE p (id INTEGER PRIMARY KEY)', 'CREATE TABLE c (id INTEGER PRIMARY KEY, x INTEGER REFERENCES p)'], { funLog: () => {} }), true)
            assert.strictEqual(g.state, 'rejected')
            assert.strictEqual(g.rej.code, 'SQLITE_BUSY')
            assert.deepStrictEqual(qs, ['p'])
            assert.deepStrictEqual(g.files, [])
        })
    })


    it('R16 欄名為空白字元(一個空白、Tab): 為有效之欄名, 作為外鍵之來源欄或目標欄皆寫出references', async function() {
        let g = await run('blank', [
            `CREATE TABLE p (${qi(' ')} INTEGER PRIMARY KEY)`,
            `CREATE TABLE c (id INTEGER PRIMARY KEY, ${qi(' ')} INTEGER REFERENCES p(${qi(' ')}), ${qi('\t')} INTEGER REFERENCES p, x INTEGER REFERENCES p(${qi(' ')}))`,
        ])
        assert.deepStrictEqual(keysOf(g.models['c.js']), { 'id': [true, null], ' ': [false, 'p. '], '\t': [false, 'p. '], 'x': [false, 'p. '] })
        assert.strictEqual(g.res.foreignKeys.c[' '].isForeignKey, true)
    })


    describe('R18 結果之次序', function() {

        it('R18 tables與foreignKeys依表名之字碼次序, 與建表次序及各表查詢完成之先後無關; 整數形狀之表名依數值在最前; 欄位維持資料庫內之次序', async function() {
            let names = ['c', 'a', 'B', '10', 'd', '_x', '9', '表']
            let sqls = ['CREATE TABLE zz (z INTEGER PRIMARY KEY, y TEXT, x TEXT)', ...names.map((n) => `CREATE TABLE ${qi(n)} (z INTEGER PRIMARY KEY, y TEXT, x INTEGER REFERENCES zz(z))`)]
            let db = path.join(dir, 'order.sqlite')
            await exec(db, sqls)
            let order = ['9', '10', 'B', '_x', 'a', 'c', 'd', '表']

            //使描述表依相反之次序完成(先被呼叫者最後完成)
            let proto = Object.getPrototypeOf(new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false }).getQueryInterface())
            let orig = proto.describeTable
            let base = { database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory: '' }
            let r1 = await was(base)
            let waits = []
            let restore = patch(proto, 'describeTable', async function(...a) {
                let r = await orig.apply(this, a)
                await new Promise((resolve) => {
                    waits.push(resolve)
                    if (waits.length === names.length + 1) {
                        waits.reverse().reduce((p, f) => p.then(f).then(() => new Promise((resolve) => setImmediate(resolve))), Promise.resolve())
                    }
                })
                return r
            })
            let r2
            try {
                r2 = await was(base)
            }
            finally {
                restore()
            }
            for (let r of [r1, r2]) {
                assert.deepStrictEqual(Object.keys(r.tables), [...order.slice(0, 7), 'zz', '表'])
                assert.deepStrictEqual(Object.keys(r.foreignKeys), order)
                for (let n of order) {
                    assert.deepStrictEqual(Object.keys(r.tables[n]), ['z', 'y', 'x'])
                }
            }
            assert.strictEqual(JSON.stringify(r1), JSON.stringify(r2))
        })
    })


    describe('R15 建表清單內有同名而分屬不同schema之表', function() {

        it('R15 公開介面: reject固定訊息(不含表名), 關閉連線一次, 不建立資料夾, 不寫診斷輸出; directory為空者亦同', async function() {
            let db = path.join(dir, 'dup.sqlite')
            await exec(db, ['CREATE TABLE secret_t (id INTEGER PRIMARY KEY)'])
            let proto = Object.getPrototypeOf(new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false }).getQueryInterface())
            for (let directory of ['', sub('dup-models')]) {
                let got = []
                let restore = patch(proto, 'showAllTables', async () => [{ tableName: 'secret_t', schema: 'dbo' }, { tableName: 'secret_t', schema: 'sales' }])
                try {
                    let { res: out, n } = await countClose(() => outcome(was({ database: db, username: 'u', password: 'p', dialect: 'sqlite', port: 1, storage: db, directory, funLog: (...a) => got.push(a) })))
                    assert.strictEqual(out.state, 'rejected', `了結狀態為${out.state}`)
                    assert.strictEqual(out.v, 'invalid table list: the same table name is in more than one schema, no model file written')
                    assert.strictEqual(n, 1)
                    assert.deepStrictEqual(got, [])
                }
                finally {
                    restore()
                }
                assert.ok(!fs.existsSync(sub('dup-models')))
            }
        })
    })
})
