import * as acorn from 'acorn'


//原始碼掃描(AST): 以acorn解析, 不以正規式比對原文(註解、字串內之字樣不被誤判; CRLF無影響)
//  scanConsole(code): 回傳所有對識別字console之引用(含別名、括號存取、解構之右側)之行號
//  scanOptUse(code, name): 回傳所有對識別字name之引用中, 不是getOptReader(...)之引數者之行號(含讀屬性、寫屬性、delete、遞增、當引數傳給他函數)


function parse(code) {
    return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
}


//walk, 遍歷節點(含parent), cb(node, parent, key)
function walk(node, cb, parent = null, key = '') {
    if (node === null || typeof node !== 'object') {
        return
    }
    if (Array.isArray(node)) {
        for (let n of node) {
            walk(n, cb, parent, key)
        }
        return
    }
    if (typeof node.type !== 'string') {
        return
    }
    cb(node, parent, key)
    for (let k of Object.keys(node)) {
        if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') {
            continue
        }
        walk(node[k], cb, node, k)
    }
}


//isRef, Identifier是否為對變數之引用(排除屬性名與物件字面量之鍵)
function isRef(node, parent, key) {
    if (parent === null) {
        return true
    }
    if (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) {
        return false
    }
    if (parent.type === 'Property' && key === 'key' && !parent.computed) {
        //簡寫屬性{ console }之key與value為同一節點, 其value之引用另由value走訪抓到
        return false
    }
    if ((parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && key === 'key' && !parent.computed) {
        return false
    }
    return true
}


function scanConsole(code) {
    let lines = []
    walk(parse(code), (node, parent, key) => {
        if (node.type === 'Identifier' && node.name === 'console' && isRef(node, parent, key)) {
            lines.push(node.loc.start.line)
        }
    })
    return lines
}


function scanOptUse(code, name = 'opt') {
    let lines = []
    walk(parse(code), (node, parent, key) => {
        if (node.type !== 'Identifier' || node.name !== name || !isRef(node, parent, key)) {
            return
        }
        //函數參數與宣告
        if (parent && /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(parent.type) && key === 'params') {
            return
        }
        if (parent && parent.type === 'VariableDeclarator' && key === 'id') {
            return
        }
        //getOptReader(..., opt, ...)之引數
        if (parent && parent.type === 'CallExpression' && key === 'arguments' && parent.callee.type === 'Identifier' && parent.callee.name === 'getOptReader') {
            return
        }
        lines.push(node.loc.start.line)
    })
    return lines
}


export { scanConsole, scanOptUse }
