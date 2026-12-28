import fs from 'fs'
import path from 'path'
import assert from 'assert'
import Sequelize from 'sequelize'
import was from '../src/WAutoSequelize.mjs'
import { loadModel } from './tools/modelVm.mjs'


//rulebook R15: showAllTables之元素為{ tableName, schema }物件(mariadb、mssql)時, 以tableName為表名;
//本檔以公開介面WAutoSequelize跑mariadb方言全程: sequelize之mariadb方言(連線管理、Query之結果整理、QueryInterface)皆為真實程式, 只有驅動('mariadb'模組)為替身,
//其回傳為驅動之原始列(INFORMATION_SCHEMA之欄名), { tableName, schema }物件由sequelize自身之handleShowTablesQuery產生; 不連任何伺服器

let dirTmp = path.resolve('./test/_tmp/api-mariadb')

//TABLES, 兩張表與其描述(SHOW FULL COLUMNS之原始列); t2.t1_id為指向t1.id之外鍵
let TABLES = ['t1', 't2']
let col = (Field, Type, extra = {}) => ({ Field, Type, Null: 'NO', Key: '', Default: null, Extra: '', Comment: '', ...extra })
let COLUMNS = {
    t1: [col('id', 'int(11)', { Key: 'PRI', Extra: 'auto_increment' }), col('name', 'varchar(50)')],
    t2: [col('id', 'int(11)', { Key: 'PRI', Extra: 'auto_increment' }), col('t1_id', 'int(11)', { Key: 'MUL' })],
}
let FKS = {
    t2: [{ constraint_name: 'fk_t2_t1', source_schema: 'db1', source_table: 'db1', source_column: 't1_id', target_schema: 'db1', target_table: 't1', target_column: 'id', extra: '', column_key: 'MUL' }],
}


//fakeDriver, 'mariadb'驅動之替身: 依sql回傳原始列, 記下收到之sql與建立連線之設定
function fakeDriver(sqls, cfgs = []) {
    //每次createConnection回傳新物件(連線池以物件身分追蹤連線, 共用一個物件會使drain不完成)
    let connect = () => ({
        serverVersion: () => '10.11.6-MariaDB',
        on: () => {},
        isValid: () => true,
        end: async () => {},
        query: async (sql) => {
            sqls.push(sql)
            if (/FROM INFORMATION_SCHEMA\.TABLES/.test(sql)) {
                return TABLES.map((TABLE_NAME) => ({ TABLE_NAME, TABLE_SCHEMA: 'db1' }))
            }
            if (/INFORMATION_SCHEMA\.KEY_COLUMN_USAGE/.test(sql)) {
                let t = TABLES.find((n) => sql.includes(`K.TABLE_NAME = '${n}'`))
                return (t && FKS[t]) || []
            }
            let m = /^SHOW FULL COLUMNS FROM (?:`[^`]*`\.)?`([^`]*)`;$/.exec(sql)
            if (m) {
                return COLUMNS[m[1]] || []
            }
            return []
        },
    })
    return {
        createConnection: async (cfg) => {
            cfgs.push(cfg)
            return connect()
        },
    }
}


//withFakeMariadb, 只把sequelize之'mariadb'驅動換成替身(其餘方言之驅動照常載入), 結束後還原
async function withFakeMariadb(sqls, fn, cfgs) {
    let cm = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false }).connectionManager
    let proto = Object.getPrototypeOf(Object.getPrototypeOf(cm))
    assert.ok(Object.prototype.hasOwnProperty.call(proto, '_loadDialectModule'), 'sequelize之連線管理器改版, 替身無法接上')
    let orig = proto._loadDialectModule
    let driver = fakeDriver(sqls, cfgs)
    proto._loadDialectModule = function(name) {
        return name === 'mariadb' ? driver : orig.call(this, name)
    }
    try {
        return await fn()
    }
    finally {
        proto._loadDialectModule = orig
    }
}


describe('api-mariadb (R15 表清單之元素為{ tableName, schema }物件)', function() {
    this.timeout(30000)

    before(function() {
        fs.rmSync(dirTmp, { recursive: true, force: true })
    })

    after(function() {
        fs.rmSync(dirTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    it('R15 前提: sequelize之mariadb方言showAllTables回{ tableName, schema }物件(本檔替身走的即此路徑)', async function() {
        await withFakeMariadb([], async () => {
            let seq = new Sequelize('db1', 'u', 'pw12345', { dialect: 'mariadb', port: 3306, logging: false })
            let names = await seq.getQueryInterface().showAllTables()
            await seq.close()
            assert.deepStrictEqual(names, [{ tableName: 't1', schema: 'db1' }, { tableName: 't2', schema: 'db1' }])
        })
    })

    it('R15 公開介面之mariadb方言: 產出t1.js、t2.js, 回傳之tables鍵為表名, 外鍵查詢與描述表帶正確表名, t2之references指向t1.id', async function() {
        let directory = path.join(dirTmp, 'models')
        let sqls = []
        let cfgs = []
        let r = await withFakeMariadb(sqls, () => was({ database: 'db1', username: 'u', password: 'pw12345', dialect: 'mariadb', port: 3306, directory }), cfgs)

        //呼叫端給之連線參數原樣到達驅動
        assert.ok(cfgs.length >= 1)
        for (let c of cfgs) {
            assert.deepStrictEqual([c.database, c.user, c.password, c.port], ['db1', 'u', 'pw12345', 3306])
        }

        assert.deepStrictEqual(fs.readdirSync(directory).sort(), ['t1.js', 't2.js'])
        assert.deepStrictEqual(Object.keys(r.tables).sort(), ['t1', 't2'])
        assert.deepStrictEqual(Object.keys(r.foreignKeys), ['t2'])

        //外鍵查詢: 每表一次, 表名與資料庫名逐字正確
        let fkSqls = sqls.filter((s) => s.includes('KEY_COLUMN_USAGE'))
        assert.strictEqual(fkSqls.length, 2)
        for (let t of TABLES) {
            assert.strictEqual(fkSqls.filter((s) => s.includes(`K.TABLE_NAME = '${t}'`) && s.includes('K.CONSTRAINT_SCHEMA = \'db1\'')).length, 1, t)
        }
        //描述表: 每表一次, 以字串表名呼叫
        assert.deepStrictEqual(sqls.filter((s) => s.startsWith('SHOW FULL COLUMNS')).sort(), ['SHOW FULL COLUMNS FROM `t1`;', 'SHOW FULL COLUMNS FROM `t2`;'])
        assert.ok(!sqls.some((s) => s.includes('[object Object]')), '查詢不得帶入[object Object]')

        //模型檔: 表名、欄位與外鍵
        let m1 = loadModel(fs.readFileSync(path.join(directory, 't1.js'), 'utf8'))
        let m2 = loadModel(fs.readFileSync(path.join(directory, 't2.js'), 'utf8'))
        assert.ok(m1.ok && m2.ok)
        assert.strictEqual(m1.name, 't1')
        assert.strictEqual(m1.opts.tableName, 't1')
        assert.deepStrictEqual([...m1.keys].sort(), ['id', 'name'])
        assert.strictEqual(m2.name, 't2')
        assert.deepStrictEqual([...m2.keys].sort(), ['id', 't1_id'])
        assert.strictEqual(m2.attrs.t1_id.references.model, 't1')
        assert.strictEqual(m2.attrs.t1_id.references.key, 'id')
    })

    it('R12 資料庫回報之列舉型別為小寫enum(...)(伺服器之原始列): 模型檔為DataTypes.ENUM與各值, 不是型別字串', async function() {
        //sequelize之describeTable把開頭之enum轉為ENUM(值保留大小寫), 故本套件只須認大寫
        let directory = path.join(dirTmp, 'models-enum')
        let t1 = COLUMNS.t1
        COLUMNS.t1 = [...t1, col('st', 'enum(\'aB\',\'c d\')'), col('su', 'ENUM(\'x\')')]
        try {
            await withFakeMariadb([], () => was({ database: 'db1', username: 'u', password: 'pw12345', dialect: 'mariadb', port: 3306, directory }))
        }
        finally {
            COLUMNS.t1 = t1
        }
        let m1 = loadModel(fs.readFileSync(path.join(directory, 't1.js'), 'utf8'))
        assert.ok(m1.ok, String(m1.err && m1.err.message))
        assert.strictEqual(m1.attrs.st.type, 'DataTypes.ENUM("aB","c d")')
        assert.strictEqual(m1.attrs.su.type, 'DataTypes.ENUM("x")')
    })

})
