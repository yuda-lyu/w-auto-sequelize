import Sequelize from 'sequelize'
import AutoSequelize from '../../src/auto-sequelize.js'


//共用測試夾具: 不需驅動與資料庫而跑其餘方言(mysql、mariadb、postgres、mssql)之產生流程;
//以sqlite實例覆寫dialect、queryInterface之describeTable與showAllTables、query, 回傳各方言describeTable之形狀.
//比真實環境少了: 驅動、sequelize各方言自己組成之描述查詢與其結果整理(真實程式之mariadb全程見test/api-mariadb.test.mjs)


//hasOwn、own, 只認自有屬性
let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
let own = (o, k) => (hasOwn(o, k) ? o[k] : undefined)


//mk, 以第三方describeTable之累積方式(o[k]=v)組出欄位物件: k為__proto__者設定原型而非自有屬性
function mk(entries) {
    let o = {}
    for (let [k, v] of entries) {
        o[k] = v
    }
    return o
}


//col, 一個欄位描述(各方言describeTable之共同形狀)
function col(type, extra = {}) {
    return { type, allowNull: true, defaultValue: null, primaryKey: false, ...extra }
}


//rawRows, 各欄型別全名與預設值原文之查詢(postgres、mssql, 見dialects之getColumnsQuery)之結果: raw為{ 表名: { 欄名: [型別全名, 預設值原文] } }
function rawRows(raw, sql) {
    let t = Object.keys(raw).find((k) => sql.includes(`'${k}'`))
    return t === undefined ? [] : Object.entries(raw[t]).map(([n, [type, def]]) => ({ column_name: n, column_type: type, column_default: def }))
}


//describedDefault, sequelize之describeTable對預設值原文raw所給之文字(postgres、mssql; 規則取自sequelize 6.37.8之各方言query.js): 皆刪去單引號, postgres另切去轉型
function describedDefault(dialect, raw) {
    if (typeof raw !== 'string' || raw === '') {
        return raw
    }
    if (dialect === 'mssql') {
        return raw.replace('(\'', '').replace('\')', '').replace(/'/g, '')
    }
    let s = raw.replace(/'/g, '')
    let [head, cast] = s.split('::')
    return cast === undefined || cast.toLowerCase() === 'regclass)' ? s : head
}


//inject, 以注入之回傳值跑AutoSequelize.run(directory為空, 回傳各表文字): 回傳{ err, text, tables, foreignKeys, sqls, opts, describes }
//tables: showAllTables之回傳(mssql為[{ tableName }]); desc: 表名 → describeTable之回傳; onQuery(sql): 外鍵、精度與建表清單查詢之回傳值(可為promise);
//raw: 見rawRows(未給者該查詢為空結果, 預設值與型別維持所描述者); sqls、opts: 依序收到之查詢與其選項; describes: 依序收到之describeTable引數[表名, schema]
function inject({ dialect, tables, desc, raw = null, onQuery = () => [], opt = {}, db = 'db1' }) {
    let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
    seq.options.dialect = dialect
    seq.config.database = db
    let auto = new AutoSequelize(seq, null, null, { dialect, directory: '', ...opt }, () => {}, null)
    let sqls = []
    let opts = []
    let describes = []
    auto.queryInterface.showAllTables = () => Promise.resolve(tables)
    auto.queryInterface.describeTable = (t, schema) => {
        describes.push([t, schema])
        return Promise.resolve(desc instanceof Map ? desc.get(t) : own(desc, t))
    }
    seq.query = (sql, o) => {
        sqls.push(sql)
        opts.push(o)
        //回傳之形狀同sequelize之query: 給了type(SELECT、SHOWTABLES)者為各列, 未給者為[各列, 其他資訊]
        return Promise.resolve(raw !== null && sql.includes(' AS column_default ') ? rawRows(raw, sql) : onQuery(sql)).then((rows) => (o && o.type ? rows : [rows, {}]))
    }
    return new Promise((resolve) => {
        auto.run((err, text) => resolve({ err: err || null, text, tables: auto.tables, foreignKeys: auto.foreignKeys, sqls, opts, describes }))
    })
}


export {
    hasOwn,
    own,
    mk,
    col,
    describedDefault,
    inject
}
