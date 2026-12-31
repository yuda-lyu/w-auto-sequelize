import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { createRequire } from 'module'
import Sequelize from 'sequelize'
import AutoSequelize from '../src/auto-sequelize.js'
import { gen, genText, dbAll } from './tools/modelVm.mjs'


//rulebook R24: sqlite之生成欄. PRAGMA table_xinfo列出生成欄(hidden為2、3), 生成欄寫入模型檔並加註解;
//  sequelize沒有生成欄之屬性: 一律寫成allowNull: true, 使不給值之新增不被驗證擋下, 亦不寫入該欄; 回傳之tables之allowNull為資料庫所宣告者;
//  含生成欄之表不使用sequelize之describeTable(其結果沒有生成欄, 而生成欄有索引時拋錯), 其餘欄之描述須與它相同
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/api-generated')

let NOTE = '// generated column: the database computes the value, do not give one'

//run, 建立sqlite實檔並產生模型
async function run(name, sqls) {
    let g = await gen(path.join(dir, name), sqls)
    assert.equal(g.state, 'resolved', String(g.rej && (g.rej.stack || g.rej)))
    return g
}

//withModel, 以真實之sequelize載入模型檔t.js並執行fn(M)
async function withModel(g, fn) {
    let seq = new Sequelize({ dialect: 'sqlite', storage: g.db, logging: false, define: { timestamps: false } })
    try {
        return await fn(createRequire(import.meta.url)(path.join(g.md, 't.js'))(seq, Sequelize.DataTypes))
    }
    finally {
        await seq.close()
    }
}

//plain, 物件轉為可供deepEqual者
let plain = (v) => JSON.parse(JSON.stringify(v))


describe('api-generated (R24 sqlite之生成欄)', function() {
    this.timeout(30000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    it('G1 VIRTUAL與STORED之生成欄皆寫入模型檔(依資料庫內之欄次)並加註解, 不可空者寫成allowNull: true; 回傳之tables含該欄而維持所宣告者', async function() {
        let g = await run('kinds', ['CREATE TABLE t (id INTEGER PRIMARY KEY, a INTEGER DEFAULT 2, v INTEGER GENERATED ALWAYS AS (a * 2) VIRTUAL NOT NULL, s TEXT AS (a || \'x\') STORED, z TEXT NOT NULL)'])
        let m = g.models['t.js']
        assert.ok(m.ok, String(m.err))
        assert.deepEqual([...m.keys], ['id', 'a', 'v', 's', 'z'])
        assert.deepEqual(plain(m.attrs.v), { type: 'DataTypes.INTEGER', allowNull: true, unique: false })
        assert.deepEqual(plain(m.attrs.s), { type: 'DataTypes.TEXT', allowNull: true, unique: false })
        assert.equal(m.attrs.z.allowNull, false)
        let code = fs.readFileSync(path.join(g.md, 't.js'), 'utf8')
        assert.equal(code.split(NOTE).length - 1, 2)
        assert.ok(code.includes(`'v': {\n\t\t\t${NOTE}\n\t\t\ttype: DataTypes.INTEGER,\n`), code)
        assert.ok(code.includes(`'s': {\n\t\t\t${NOTE}\n`), code)
        assert.equal(g.res.tables.t.v.allowNull, false)
        assert.equal(g.res.tables.t.s.allowNull, true)
    })

    it('G2 以模型新增(create、bulkCreate)而不給生成欄: 新增成功, 該欄為資料庫所算之值, 可查得', async function() {
        let g = await run('create', ['CREATE TABLE t (id INTEGER PRIMARY KEY, a INTEGER NOT NULL DEFAULT 2, v INTEGER AS (a * 2) VIRTUAL NOT NULL, s TEXT NOT NULL AS (a || \'x\') STORED)', 'INSERT INTO t (id) VALUES (1)'])
        let rows = await withModel(g, async (M) => {
            await M.create({ id: 2 })
            await M.bulkCreate([{ id: 3, a: 5 }, { id: 4 }])
            return (await M.findAll({ order: ['id'] })).map((r) => r.get({ plain: true }))
        })
        assert.deepEqual(rows, [{ id: 1, a: 2, v: 4, s: '2x' }, { id: 2, a: 2, v: 4, s: '2x' }, { id: 3, a: 5, v: 10, s: '5x' }, { id: 4, a: 2, v: 4, s: '2x' }])
    })

    it('G3 生成欄有索引(一般、唯一、與他欄合為一個索引)或外鍵: 不影響其他表, 各欄之unique與references照常', async function() {
        let g = await run('index', [
            'CREATE TABLE p (id INTEGER PRIMARY KEY)',
            'CREATE TABLE t (id INTEGER PRIMARY KEY, a INTEGER, v INTEGER AS (a * 2), u INTEGER AS (a * 3) UNIQUE, w INTEGER AS (a * 4) STORED REFERENCES p(id), b INTEGER, x INTEGER REFERENCES p(id), y TEXT UNIQUE)',
            'CREATE INDEX i1 ON t(v)',
            'CREATE UNIQUE INDEX i2 ON t(b, v)',
            'CREATE TABLE q (id INTEGER PRIMARY KEY, y TEXT UNIQUE)',
        ])
        assert.deepEqual(g.files, ['p.js', 'q.js', 't.js'])
        let m = g.models['t.js']
        assert.deepEqual(m.keys.map((k) => [k, m.attrs[k].unique]), [['id', false], ['a', false], ['v', 'true'], ['u', 'true'], ['w', false], ['b', 'true'], ['x', false], ['y', 'true']])
        assert.deepEqual([plain(m.attrs.w.references), plain(m.attrs.x.references)], [{ model: 'p', key: 'id' }, { model: 'p', key: 'id' }])
        //一般之表之唯一欄, 寫法相同
        assert.equal(g.models['q.js'].attrs.y.unique, 'true')
    })

    it('G4 含生成欄之表, 其餘各欄之描述與模型檔與沒有生成欄之同一張表相同(型別、可空、預設值、主鍵、複合主鍵、唯一、外鍵、特殊名稱、註解以外之全部文字)', async function() {
        let cols = [
            'k1 INTEGER NOT NULL', 'k2 VARCHAR(9) NOT NULL', 'a INTEGER DEFAULT 5', 'b TINYINT(1) DEFAULT 1', 'c TINYINT(1) DEFAULT 0', 'd TINYINT(1) DEFAULT 5', 'e TINYINT(1) DEFAULT \'0\'', 'f TEXT DEFAULT \'it\'\'s\'', 'g DATETIME DEFAULT CURRENT_TIMESTAMP',
            'h TEXT DEFAULT NULL', 'i DECIMAL(10,2) NOT NULL DEFAULT 1.5', '"constructor" TEXT', '"o\'k" TEXT DEFAULT (1+2)', 'untyped', 'j INTEGER REFERENCES p(id)', 'l TEXT UNIQUE', '"tinyint" tinyint(1) DEFAULT 1',
        ]
        let sqls = (ex) => [
            'CREATE TABLE p (id INTEGER PRIMARY KEY)',
            `CREATE TABLE t (${[...cols, ...ex, 'PRIMARY KEY (k2, k1)', 'UNIQUE (a, b)'].join(', ')})`,
            'CREATE INDEX i1 ON t(c, d)',
        ]
        let a = await genText(AutoSequelize, path.join(dir, 'plain'), sqls([]))
        let b = await genText(AutoSequelize, path.join(dir, 'withgen'), sqls(['zz INTEGER AS (a + 1)']))
        assert.equal(a.err, null)
        assert.equal(b.err, null, String(b.err && b.err.stack))
        let { zz, ...rest } = b.tables.t
        assert.deepEqual(Object.keys(rest), Object.keys(a.tables.t))
        for (let k of Object.keys(rest)) {
            assert.deepEqual(rest[k], a.tables.t[k], k)
        }
        assert.equal(zz.type, 'INTEGER')
        let cut = b.text.t.replace(/,\n\t\t'zz': \{[^}]*\}/, '')
        assert.equal(cut, a.text.t)
    })

    it('[對照] G5 沒有生成欄之表仍由sequelize之describeTable描述; 虛擬表之隱藏欄不列出', async function() {
        let g = await run('fts', ['CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT)', 'CREATE VIRTUAL TABLE f USING fts5(body)'])
        assert.deepEqual(Object.keys(g.res.tables.t), ['id', 'a'])
        assert.deepEqual(Object.keys(g.res.tables.f), ['body'])
        assert.deepEqual([...g.models['f.js'].keys], ['body'])
        let rows = await dbAll(g.db, 'PRAGMA table_xinfo(f)')
        assert.ok(rows.some((r) => r.hidden === 1), '前提: 虛擬表有隱藏欄')
    })
})
