import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { pathToFileURL } from 'url'
import { exec, dbAll } from './tools/modelVm.mjs'


//rulebook R26: 收檔案或資料夾路徑之選項(directory、storage、sqlite未給storage時之database), 相對路徑於呼叫當時依工作目錄定案, 其後切換工作目錄不影響讀寫之位置.
//  切換只在子行程內做(工作目錄屬整個行程, 不得在測試行程內切換): 子行程於甲夾呼叫後立即切換到放有同名項目之乙夾
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/api-cwd')
let child = path.resolve('./test/tools/cwdChild.mjs')

//treeOf, 資料夾內之全部檔案與內容(十六進位)
function treeOf(root) {
    let out = {}
    for (let e of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (e.isFile()) {
            let fp = path.join(e.parentPath, e.name)
            out[path.relative(root, fp).replace(/\\/g, '/')] = fs.readFileSync(fp).toString('hex')
        }
    }
    return out
}

//setup, 建立甲夾a(表ta)與乙夾b(表tb, 另有同名之模型檔), 工作目錄為各夾內之w, 其內有同名之資料庫檔與models, 上一層亦有models
async function setup(name) {
    let a = path.join(dir, name, 'a')
    let b = path.join(dir, name, 'b')
    for (let [d, t] of [[a, 'ta'], [b, 'tb']]) {
        fs.mkdirSync(path.join(d, 'w', 'models'), { recursive: true })
        fs.mkdirSync(path.join(d, 'models'), { recursive: true })
        await exec(path.join(d, 'w', 'x.sqlite'), [`CREATE TABLE ${t} (id INTEGER PRIMARY KEY)`])
    }
    for (let m of ['models', 'w/models']) {
        fs.writeFileSync(path.join(b, m, 'ta.js'), 'keep')
    }
    return { a, b }
}

//run, 於甲夾之w以子行程呼叫(opt)後立即切換到乙夾之w, 回傳子行程印出之結果;
//執行緒池只留一個執行緒, 並由子行程先以一件工作占住: sqlite於執行緒池內才開檔, 占住者必於切換之後才開
function run(a, b, opt) {
    return new Promise((resolve, reject) => {
        let p = spawn(process.execPath, [child, pathToFileURL(path.resolve('./src/WAutoSequelize.mjs')).href, path.join(b, 'w'), JSON.stringify(opt)], { cwd: path.join(a, 'w'), env: { ...process.env, UV_THREADPOOL_SIZE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        let out = ''
        let err = ''
        p.stdout.on('data', (d) => {
            out += d
        })
        p.stderr.on('data', (d) => {
            err += d
        })
        p.on('error', reject)
        p.on('close', (code) => {
            if (code !== 0) {
                reject(new Error(`子行程離開碼${code}: ${err}`))
                return
            }
            resolve(JSON.parse(out))
        })
    })
}


describe('api-cwd (R26 相對路徑於呼叫當時定案)', function() {
    this.timeout(60000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    let base = { username: 'u', password: 'p', dialect: 'sqlite', port: 1 }
    for (let [i, [name, rel, to]] of [
        ['storage與directory皆為相對路徑', { database: 'd', storage: 'x.sqlite', directory: 'models' }, 'w/models'],
        ['未給storage而database為相對路徑之檔案, directory為上一層之夾', { database: './x.sqlite', directory: '../models' }, 'models'],
        ['未給directory(預設./models)', { database: 'd', storage: './x.sqlite' }, 'w/models'],
    ].entries()) {
        it(`W1 ${name}: 讀甲夾之資料庫, 模型檔寫在甲夾, 乙夾之資料庫與同名模型檔不變`, async function() {
            let { a, b } = await setup(`w1-${i}`)
            let before = treeOf(b)
            let r = await run(a, b, { ...base, ...rel })
            assert.deepEqual(r, { state: 'resolved', tables: ['ta'], cwd: path.join(b, 'w') })
            assert.ok(fs.readFileSync(path.join(a, to, 'ta.js'), 'utf8').includes('sequelize.define(\'ta\''))
            assert.deepEqual(Object.keys(treeOf(a)).sort(), [`${to}/ta.js`, 'w/x.sqlite'].sort())
            assert.ok(JSON.stringify(treeOf(b)) === JSON.stringify(before), '乙夾之內容不得改變')
        })
    }

    it('[對照] W2 絕對路徑: 切換工作目錄前後結果相同', async function() {
        let { a, b } = await setup('w2')
        let before = treeOf(b)
        let r = await run(a, b, { ...base, database: 'd', storage: path.join(a, 'w', 'x.sqlite'), directory: path.join(a, 'models') })
        assert.deepEqual(r, { state: 'resolved', tables: ['ta'], cwd: path.join(b, 'w') })
        assert.deepEqual(Object.keys(treeOf(a)).sort(), ['models/ta.js', 'w/x.sqlite'])
        assert.ok(JSON.stringify(treeOf(b)) === JSON.stringify(before), '乙夾之內容不得改變')
    })

    it('W3 storage為\':memory:\'(或未給storage而database為\':memory:\'): 為記憶體資料庫, 沒有表, 不在工作目錄建立檔案', async function() {
        for (let [i, ex] of [{ database: 'd', storage: ':memory:' }, { database: ':memory:' }].entries()) {
            let { a, b } = await setup(`w3-${i}`)
            let before = [treeOf(a), treeOf(b)]
            let r = await run(a, b, { ...base, ...ex, directory: '' })
            assert.deepEqual(r, { state: 'resolved', tables: [], cwd: path.join(b, 'w') })
            assert.ok(JSON.stringify([treeOf(a), treeOf(b)]) === JSON.stringify(before))
        }
    })

    it('[對照] W4 前提: 甲、乙兩夾之資料庫內容不同(表名不同), 讀錯者必現形', async function() {
        let { a, b } = await setup('w4')
        let names = async (d) => (await dbAll(path.join(d, 'w', 'x.sqlite'), 'SELECT name FROM sqlite_master')).map((r) => r.name)
        assert.deepEqual([await names(a), await names(b)], [['ta'], ['tb']])
    })
})
