import { builtinModules } from 'module'
import { Linter } from 'eslint'


//rulebook R11 之守門掃描器: 以AST取出一份原始碼載入之模組名稱(require、import、export … from、import()),
//名稱不是字串字面值、或以其他方式取得載入能力(require之別名或傳遞、module.require、createRequire)者無從得知載入何物, 一律列入opaque
//已知盲點: eval與new Function內之文字、以計算得到之屬性名取得require(如globalThis['req' + 'uire'])


//scan, 回傳{ mods: 載入之模組名稱(依出現次序, 不去重), opaque: [{ line, text }] }
function scan(code) {
    let linter = new Linter()
    let mods = []
    let opaque = []

    linter.defineRule('dep-scan', {
        create(context) {
            let sc = context.getSourceCode()

            function add(node, source) {
                if (source && source.type === 'Literal' && typeof source.value === 'string') {
                    mods.push(source.value)
                }
                else {
                    opaque.push({ line: node.loc.start.line, text: sc.getText(node) })
                }
            }

            return {
                ImportDeclaration: (n) => add(n, n.source),
                ExportAllDeclaration: (n) => add(n, n.source),
                ExportNamedDeclaration: (n) => {
                    if (n.source) {
                        add(n, n.source)
                    }
                },
                ImportExpression: (n) => add(n, n.source),
                Identifier: (n) => {
                    if (n.name === 'createRequire') {
                        add(n.parent, null)
                    }
                    else if (n.name === 'require') {
                        let p = n.parent
                        add(p, p.type === 'CallExpression' && p.callee === n && p.arguments.length === 1 ? p.arguments[0] : null)
                    }
                },
            }
        },
    })

    let msgs = linter.verify(code, { parserOptions: { ecmaVersion: 2022, sourceType: 'module' }, rules: { 'dep-scan': 2 } })
    let fatal = msgs.find((m) => m.fatal)
    if (fatal) {
        throw new Error(`無法解析: ${fatal.message}(第${fatal.line}行)`)
    }
    return { mods, opaque }
}


//packageOf, 模組名稱所屬之外部套件名稱; 相對路徑與Node內建模組者為null
function packageOf(name) {
    if (/^\.{1,2}(\/|$)/.test(name) || name.startsWith('node:') || builtinModules.includes(name)) {
        return null
    }
    let ss = name.split('/')
    return name.startsWith('@') ? ss.slice(0, 2).join('/') : ss[0]
}


export {
    scan,
    packageOf
}
