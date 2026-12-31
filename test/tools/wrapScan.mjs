import { Linter } from 'eslint'


//rulebook R12 之守門掃描器: 以AST找出「組成模型檔文字或SQL」之字串串接站點, 逐一分類其每個非字面值之運算元,
//預設拒絕(default-deny): 只有 ①經核可之包裝函數呼叫(WRAPPERS) ②清單內(ALLOW)已審查為非外來值之運算式 才算通過, 其餘一律為違規(unwrapped)
//掃描之形式: `+`串接鏈(含至少一個字串字面值)、`+=`之右側(整個右側皆視為字串脈絡)、含運算式之樣板字串、字串字面值之.concat(...)
//已知盲點(以釘住筆數之方式監看, 見countsOf): 陣列.join、.replace之回呼、String.raw、展開運算, 此類站點之筆數若變動, 守門測試失敗並要求審查


//WRAPPERS, 核可之包裝(其回傳值內之外來文字已為字串字面值、識別字或跳脫後之SQL字面值)
const WRAPPERS = ['jsStr', 'jsKey', 'jsProp', 'jsVal', 'jsEnum', 'jsPlain', 'jsLen', 'jsDec', 'escMysql', 'escPg', 'escMssql', 'quoteSqlite', 'renderType', 'renderUserType', 'renderDefault', 'renderKnown']
//WRAPPER_MEMBERS, 以成員形式呼叫之包裝(原始碼文字)
const WRAPPER_MEMBERS = ['dialects.sqlite.quoteIdent']


//flatten, `+`串接鏈展平為運算元陣列
function flatten(node) {
    if (node.type === 'BinaryExpression' && node.operator === '+') {
        return [...flatten(node.left), ...flatten(node.right)]
    }
    return [node]
}


//matches, 運算式原文是否在清單內(清單為原文陣列或判斷函數)
function matches(list, t) {
    return typeof list === 'function' ? list(t) : list.includes(t)
}


//scan, 掃描一份原始碼; allow為該檔已審查為非外來值之運算式原文(陣列或判斷函數), known為已知含外來值但屬範圍外之站點(如typescript分支, 經公開介面無法觸及)之運算式原文(陣列或判斷函數); 回傳{ sites, parseError, counts }
//sites: [{ line, kind('concat'|'assign'|'template'|'method'), operand(原文), status('literal'|'wrapped'|'allowed'|'known'|'unwrapped') }]
function scan(code, { allow = [], known = [] } = {}) {
    let linter = new Linter()
    let sites = []
    let counts = { join: 0, concat: 0, replace: 0, raw: 0, spread: 0, stringCall: 0 }

    linter.defineRule('wrap-scan', {
        create(context) {
            let sc = context.getSourceCode()
            let text = (n) => sc.getText(n)
            let line = (n) => n.loc.start.line

            //classify, 單一運算元之分類(遞迴處理條件式、邏輯式與樣板字串)
            function classify(n, kind, root) {
                if (n.type === 'Literal') {
                    sites.push({ line: line(root), kind, operand: text(n), status: 'literal' })
                    return
                }
                if (n.type === 'TemplateLiteral') {
                    if (n.expressions.length === 0) {
                        sites.push({ line: line(root), kind, operand: text(n), status: 'literal' })
                    }
                    else {
                        for (let e of n.expressions) {
                            classify(e, 'template', root)
                        }
                    }
                    return
                }
                if (n.type === 'ConditionalExpression') {
                    classify(n.consequent, kind, root)
                    classify(n.alternate, kind, root)
                    return
                }
                if (n.type === 'LogicalExpression') {
                    classify(n.left, kind, root)
                    classify(n.right, kind, root)
                    return
                }
                if (n.type === 'BinaryExpression' && n.operator === '+') {
                    for (let o of flatten(n)) {
                        classify(o, kind, root)
                    }
                    return
                }
                if (n.type === 'CallExpression') {
                    let callee = text(n.callee)
                    if (WRAPPERS.includes(callee) || WRAPPER_MEMBERS.includes(callee)) {
                        sites.push({ line: line(root), kind, operand: text(n), status: 'wrapped' })
                        return
                    }
                }
                let t = text(n)
                sites.push({ line: line(root), kind, operand: t, status: matches(allow, t) ? 'allowed' : (matches(known, t) ? 'known' : 'unwrapped') })
            }

            return {
                BinaryExpression(node) {
                    if (node.operator !== '+') {
                        return
                    }
                    //只處理串接鏈之根
                    if (node.parent && node.parent.type === 'BinaryExpression' && node.parent.operator === '+') {
                        return
                    }
                    //右側為+=者由AssignmentExpression處理
                    let ops = flatten(node)
                    let isStr = ops.some((o) => (o.type === 'Literal' && typeof o.value === 'string') || o.type === 'TemplateLiteral')
                    if (!isStr) {
                        return
                    }
                    if (node.parent && node.parent.type === 'AssignmentExpression' && node.parent.operator === '+=' && node.parent.right === node) {
                        return
                    }
                    for (let o of ops) {
                        classify(o, 'concat', node)
                    }
                },
                AssignmentExpression(node) {
                    if (node.operator !== '+=') {
                        return
                    }
                    for (let o of flatten(node.right)) {
                        classify(o, 'assign', node)
                    }
                },
                TemplateLiteral(node) {
                    //獨立之樣板字串(不在上列兩種脈絡內者)內之運算式
                    let p = node.parent
                    let inChain = p && ((p.type === 'BinaryExpression' && p.operator === '+') || (p.type === 'AssignmentExpression' && p.operator === '+='))
                    if (inChain || node.expressions.length === 0) {
                        return
                    }
                    for (let e of node.expressions) {
                        classify(e, 'template', node)
                    }
                },
                CallExpression(node) {
                    let c = node.callee
                    if (c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier') {
                        let name = c.property.name
                        if (name === 'join') {
                            counts.join++
                        }
                        else if (name === 'concat') {
                            counts.concat++
                            if (c.object.type === 'Literal' && typeof c.object.value === 'string') {
                                for (let a of node.arguments) {
                                    classify(a, 'method', node)
                                }
                            }
                        }
                        else if (name === 'replace' || name === 'replaceAll') {
                            counts.replace++
                        }
                        else if (name === 'raw' && c.object.type === 'Identifier' && c.object.name === 'String') {
                            counts.raw++
                        }
                    }
                    if (c.type === 'Identifier' && c.name === 'String') {
                        counts.stringCall++
                    }
                },
                SpreadElement() {
                    counts.spread++
                },
                TaggedTemplateExpression() {
                    //標籤樣板(如String.raw`...`)之內容不經上列分類, 計入盲點
                    counts.raw++
                },
            }
        },
    })

    let msgs = linter.verify(code, { parserOptions: { ecmaVersion: 2022, sourceType: 'script' }, rules: { 'wrap-scan': 2 } })
    let fatal = msgs.filter((m) => m.fatal)
    return { sites, parseError: fatal.length > 0 ? fatal[0].message : null, counts }
}


//summarize, 彙總: { total, literal, wrapped, allowed: { 原文: 筆數 }, known: { 原文: 筆數 }, unwrapped: [{ line, kind, operand }] }
function summarize(sites) {
    let out = { total: sites.length, literal: 0, wrapped: 0, allowed: {}, known: {}, unwrapped: [] }
    for (let s of sites) {
        if (s.status === 'literal') {
            out.literal++
        }
        else if (s.status === 'wrapped') {
            out.wrapped++
        }
        else if (s.status === 'allowed') {
            out.allowed[s.operand] = (out.allowed[s.operand] || 0) + 1
        }
        else if (s.status === 'known') {
            out.known[s.operand] = (out.known[s.operand] || 0) + 1
        }
        else {
            out.unwrapped.push({ line: s.line, kind: s.kind, operand: s.operand })
        }
    }
    return out
}


export { scan, summarize, WRAPPERS }
