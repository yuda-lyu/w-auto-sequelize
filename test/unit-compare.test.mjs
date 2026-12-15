import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { runCorpus, hashTree, diffTrees } from './tools/compareOut.mjs'


//rulebook R12 對拍工具(test/tools/compareOut.mjs)之鑑別力自檢: 採信「新舊輸出 0 處不同」之前, 工具本身須能抓到
//①多一個檔 ②少一個檔 ③改一個數字(另含: 內容差一個位元組之檔、空檔、只改檔名), 並且同一份原始碼跑兩次之輸出樹逐位相同(無非決定性, 否則差異無從判讀);
//另以「改動原始碼之一處」(型別對應表之一個分支)驗整條路徑(語料 → 產出 → 雜湊 → 比對)確實會因原始碼之改變而報差異
//新舊對拍之執行方式: node test/tools/compareOut.mjs --old <修前根> --new <現行根> --out <輸出夾>(修前根為修前之src副本加package.json)

let dir = path.resolve('./test/_tmp/unit-compare')
let cur = path.resolve('.')


function copyTree(a, b) {
    fs.cpSync(a, b, { recursive: true })
}


describe('unit-compare (R12 對拍工具之鑑別力)', function() {
    this.timeout(300000)

    let ta, tb
    before(async function() {
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
        await runCorpus(cur, path.join(dir, 'a'))
        await runCorpus(cur, path.join(dir, 'b'))
        ta = hashTree(path.join(dir, 'a', 'art'))
        tb = hashTree(path.join(dir, 'b', 'art'))
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })


    it('C0 語料規模: 輸出樹含各sqlite案、選項變體、各方言注入案與方言SQL(檔數 ≥ 250), 型別與預設值矩陣檔存在', function() {
        assert.ok(ta.size >= 250, `檔數 ${ta.size}`)
        for (let f of ['sqlite/fixture/models/users.js', 'sqlite/types/models/ty.js', 'sqlite/names/models/使用者表.js', 'variants/keys/camelCase/models/c.js', 'inject/mysql/default/text/users.js', 'inject/postgres/default/text/users.js', 'inject/mssql/default/text/users.js', 'inject/mariadb/default/text/users.js', 'dialectSql.txt']) {
            assert.ok(ta.has(f), `輸出樹缺 ${f}`)
        }
    })

    it('C1 無非決定性: 同一份原始碼跑兩次, 輸出樹之檔名清單與每檔內容逐位相同', function() {
        let d = diffTrees(ta, tb)
        assert.deepStrictEqual(d, { added: [], removed: [], changed: [] })
        assert.strictEqual(ta.size, tb.size)
    })

    it('C2 變異①多一個檔: 被報為added(只此一檔)', function() {
        let m = path.join(dir, 'm1')
        copyTree(path.join(dir, 'a', 'art'), m)
        fs.writeFileSync(path.join(m, 'extra.txt'), 'x', 'utf8')
        assert.deepStrictEqual(diffTrees(ta, hashTree(m)), { added: ['extra.txt'], removed: [], changed: [] })
        //子夾內多一檔
        fs.writeFileSync(path.join(m, 'sqlite', 'fixture', 'models', 'extra.js'), '', 'utf8')
        assert.deepStrictEqual(diffTrees(ta, hashTree(m)).added, ['extra.txt', 'sqlite/fixture/models/extra.js'])
    })

    it('C3 變異②少一個檔: 被報為removed(只此一檔)', function() {
        let m = path.join(dir, 'm2')
        copyTree(path.join(dir, 'a', 'art'), m)
        fs.rmSync(path.join(m, 'sqlite', 'fixture', 'models', 'depts.js'))
        assert.deepStrictEqual(diffTrees(ta, hashTree(m)), { added: [], removed: ['sqlite/fixture/models/depts.js'], changed: [] })
    })

    it('C4 變異③改一個數字(STRING(255)改為STRING(256)): 被報為changed(只此一檔)', function() {
        let m = path.join(dir, 'm3')
        copyTree(path.join(dir, 'a', 'art'), m)
        let f = path.join(m, 'sqlite', 'types', 'models', 'ty.js')
        let s = fs.readFileSync(f, 'utf8')
        assert.ok(s.indexOf('DataTypes.STRING(255)') >= 0, '夾具須含STRING(255)')
        fs.writeFileSync(f, s.replace('DataTypes.STRING(255)', 'DataTypes.STRING(256)'), 'utf8')
        assert.deepStrictEqual(diffTrees(ta, hashTree(m)), { added: [], removed: [], changed: ['sqlite/types/models/ty.js'] })
    })

    it('C5 其餘變異: 差一個位元組、空檔變非空、只改檔名(同內容)、SQL紀錄改一字、換行符差異, 皆被抓到', function() {
        let base = path.join(dir, 'a', 'art')
        let mk = (name, fn) => {
            let m = path.join(dir, name)
            copyTree(base, m)
            fn(m)
            return diffTrees(ta, hashTree(m))
        }
        //差一個位元組(尾端加換行)
        let d1 = mk('m4', (m) => fs.appendFileSync(path.join(m, 'dialectSql.txt'), '\n'))
        assert.deepStrictEqual(d1.changed, ['dialectSql.txt'])
        //換行符差異(LF改CRLF)
        let d2 = mk('m5', (m) => {
            let f = path.join(m, 'sqlite', 'fixture', 'models', 'users.js')
            fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'), 'utf8')
        })
        assert.deepStrictEqual(d2.changed, ['sqlite/fixture/models/users.js'])
        //只改檔名
        let d3 = mk('m6', (m) => fs.renameSync(path.join(m, 'sqlite', 'fixture', 'models', 'users.js'), path.join(m, 'sqlite', 'fixture', 'models', 'users2.js')))
        assert.deepStrictEqual(d3, { added: ['sqlite/fixture/models/users2.js'], removed: ['sqlite/fixture/models/users.js'], changed: [] })
        //SQL紀錄改一字
        let d4 = mk('m7', (m) => {
            let f = path.join(m, 'sqlite', 'names', 'sql.txt')
            fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('foreign_key_list', 'foreign_key_lisT'), 'utf8')
        })
        assert.deepStrictEqual(d4.changed, ['sqlite/names/sql.txt'])
        //空檔變非空
        let d5 = mk('m8', (m) => {
            let f = path.join(m, 'sqlite', 'empty', 'sql.txt')
            fs.appendFileSync(f, 'x')
        })
        assert.deepStrictEqual(d5.changed, ['sqlite/empty/sql.txt'])
    })

    it('C6 改動原始碼之一處(型別對應表之STRING分支): 整條路徑(語料→產出→雜湊→比對)報出差異, 且差異檔皆為受該分支影響者', async function() {
        let mr = path.join(dir, 'mutroot')
        fs.mkdirSync(mr, { recursive: true })
        copyTree(path.resolve('src'), path.join(mr, 'src'))
        fs.copyFileSync(path.resolve('package.json'), path.join(mr, 'package.json'))
        let f = path.join(mr, 'src', 'auto-sequelize.js')
        let s = fs.readFileSync(f, 'utf8')
        assert.ok(s.indexOf('\'DataTypes.STRING\' + jsLen(_attr)') >= 0)
        fs.writeFileSync(f, s.replace('\'DataTypes.STRING\' + jsLen(_attr)', '\'DataTypes.STRINGX\' + jsLen(_attr)'), 'utf8')
        await runCorpus(mr, path.join(dir, 'c'))
        let d = diffTrees(ta, hashTree(path.join(dir, 'c', 'art')))
        assert.deepStrictEqual(d.added, [])
        assert.deepStrictEqual(d.removed, [])
        assert.ok(d.changed.length >= 20, `差異檔數 ${d.changed.length}`)
        assert.ok(d.changed.includes('sqlite/types/models/ty.js'))
        assert.ok(d.changed.includes('inject/mysql/default/text/users.js'))
        //未用到VARCHAR/STRING之檔不受影響(dialectSql.txt、空資料庫案)
        assert.ok(!d.changed.includes('dialectSql.txt'))
        assert.ok(!d.changed.includes('sqlite/empty/result.json'))
    })
})
