// put in seperate file to keep main sequelize-auto clean
'use strict'

//let Sequelize = require('sequelize')
//let _ = Sequelize.Utils._;
let _ = require('lodash')
let rep = require('wsemi/src/rep.mjs').default

function getModelFileStart(indentation, spaces, tableName) {
    let fileStart = '/* jshint indent: ' + indentation + ' */\n'
    fileStart += '// tslint:disable\n'
    fileStart += 'import * as sequelize from \'sequelize\';\n'
    fileStart += 'import {DataTypes} from \'sequelize\';\n'
    fileStart += 'import {' + tableName + 'Instance, ' + tableName + 'Attribute} from \'./db\';\n\n'
    fileStart += 'module.exports = function(sequelize: sequelize.Sequelize, DataTypes: DataTypes) {\n'
    fileStart += spaces + 'return sequelize.define<' + tableName + 'Instance, ' + tableName + 'Attribute>(\'' + tableName + '\', {\n'
    return fileStart
}

function generateTableModels(tableNames, isSpaces, indentation, isCamelCase, isCamelCaseForFile) {
    let spaces = rep(isSpaces === true ? ' ' : '\t', indentation)

    return generateImports() + generateInterface() + generateTableMapper()

    function generateImports() {
        let fileTextOutput = '// tslint:disable\n'
        fileTextOutput += 'import * as path from \'path\';\n'
        fileTextOutput += 'import * as sequelize from \'sequelize\';\n'
        fileTextOutput += 'import * as def from \'./db\';\n\n'
        return fileTextOutput
    }

    function generateInterface() {
        let fileTextOutput = 'export interface ITables {\n'
        for (let i = 0; i < tableNames.length; i++) {
            let table = isCamelCase ? _.camelCase(tableNames[i]) : tableNames[i]

            fileTextOutput += spaces + table + ':def.' + table + 'Model;\n'
        }
        fileTextOutput += '}\n\n'
        return fileTextOutput
    }

    function generateTableMapper() {
        let fileTextOutput = 'export const getModels = function(seq:sequelize.Sequelize):ITables {\n'
        fileTextOutput += spaces + 'const tables:ITables = {\n'
        for (let i = 0; i < tableNames.length; i++) {
            let tableForClass = isCamelCase ? _.camelCase(tableNames[i]) : tableNames[i]
            let tableForFile = isCamelCaseForFile ? _.camelCase(tableNames[i]) : tableNames[i]

            fileTextOutput += spaces + spaces + tableForClass + ': seq.import(path.join(__dirname, \'./' + tableForFile + '\')),\n'
        }
        fileTextOutput += spaces + '};\n'
        fileTextOutput += spaces + 'return tables;\n'
        fileTextOutput += '};\n'
        return fileTextOutput
    }
}

exports.model = {
    getModelFileStart,
    generateTableModels
}

function getDefinitionFileStart() {
    return '// tslint:disable\nimport * as Sequelize from \'sequelize\';\n\n'
}

function getTableDefinition(tsTableDefAttr, tableName) {
    let tableDef = '\n// table: ' + tableName + '\n'
    tableDef += tsTableDefAttr + '\n}\n'
    tableDef += 'export interface ' + tableName + 'Instance extends Sequelize.Instance<' + tableName + 'Attribute>, ' + tableName + 'Attribute { }\n'
    tableDef += 'export interface ' + tableName + 'Model extends Sequelize.Model<' + tableName + 'Instance, ' + tableName + 'Attribute> { }\n'
    return tableDef
}

//TS_TYPES, 型別運算式(DataTypes之名稱)對應之typescript型別; 不在表內者(JSON、GEOMETRY、以字串寫出之型別等)為any
let TS_TYPES = new Map([
    ['BOOLEAN', 'boolean'],
    ['INTEGER', 'number'],
    ['BIGINT', 'number'],
    ['REAL', 'number'],
    ['FLOAT', 'number'],
    ['DECIMAL', 'number'],
    ['DOUBLE', 'number'],
    ['STRING', 'string'],
    ['CHAR', 'string'],
    ['TEXT', 'string'],
    ['CITEXT', 'string'],
    ['ENUM', 'string'],
    ['TIME', 'string'],
    ['DATEONLY', 'string'],
    ['DATE', 'Date'],
    ['UUIDV4', 'string'],
    ['UUID', 'string']
])

//tsTypeOf, 模型檔之型別運算式對應之typescript型別: 陣列為其元素型別, 每一維加一個[]
function tsTypeOf(val) {
    let m = /^((?:DataTypes\.ARRAY\()*)DataTypes\.(\w+)/.exec(val)
    let t = m === null ? undefined : TS_TYPES.get(m[2])
    return t === undefined ? 'any' : t + rep('[]', m[1].split('(').length - 1)
}

// doing this in ts helper to not clutter up main index if statement
function getMemberDefinition(spaces, fieldName, val, allowNull) {
    if (fieldName === undefined) return ''
    return '\n' + spaces + fieldName + (allowNull === true ? '?:' : ':') + tsTypeOf(val) + ';'
}

exports.def = {
    getDefinitionFileStart,
    getTableDefinition,
    getMemberDefinition
}
