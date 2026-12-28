
//let _ = Sequelize.Utils._;
let _ = require('lodash')
let SqlString = require('./sql-string')


//寫入SQL之外來文字(表名、資料庫名、schema)一律經下列各方言之跳脫函數(rulebook R12): sqlite之PRAGMA引數為識別字, 其餘為字串字面值

//SQLITE_KEYWORDS, sqlite之關鍵字(不能直接當PRAGMA引數之識別字, 須加雙引號)
const SQLITE_KEYWORDS = ['ABORT', 'ACTION', 'ADD', 'AFTER', 'ALL', 'ALTER', 'ALWAYS', 'ANALYZE', 'AND', 'AS', 'ASC', 'ATTACH', 'AUTOINCREMENT', 'BEFORE', 'BEGIN', 'BETWEEN', 'BY', 'CASCADE', 'CASE', 'CAST', 'CHECK', 'COLLATE', 'COLUMN', 'COMMIT', 'CONFLICT', 'CONSTRAINT', 'CREATE', 'CROSS', 'CURRENT', 'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP', 'DATABASE', 'DEFAULT', 'DEFERRABLE', 'DEFERRED', 'DELETE', 'DESC', 'DETACH', 'DISTINCT', 'DO', 'DROP', 'EACH', 'ELSE', 'END', 'ESCAPE', 'EXCEPT', 'EXCLUDE', 'EXCLUSIVE', 'EXISTS', 'EXPLAIN', 'FAIL', 'FILTER', 'FIRST', 'FOLLOWING', 'FOR', 'FOREIGN', 'FROM', 'FULL', 'GENERATED', 'GLOB', 'GROUP', 'GROUPS', 'HAVING', 'IF', 'IGNORE', 'IMMEDIATE', 'IN', 'INDEX', 'INDEXED', 'INITIALLY', 'INNER', 'INSERT', 'INSTEAD', 'INTERSECT', 'INTO', 'IS', 'ISNULL', 'JOIN', 'KEY', 'LAST', 'LEFT', 'LIKE', 'LIMIT', 'MATCH', 'MATERIALIZED', 'NATURAL', 'NO', 'NOT', 'NOTHING', 'NOTNULL', 'NULL', 'NULLS', 'OF', 'OFFSET', 'ON', 'OR', 'ORDER', 'OTHERS', 'OUTER', 'OVER', 'PARTITION', 'PLAN', 'PRAGMA', 'PRECEDING', 'PRIMARY', 'QUERY', 'RAISE', 'RANGE', 'RECURSIVE', 'REFERENCES', 'REGEXP', 'REINDEX', 'RELEASE', 'RENAME', 'REPLACE', 'RESTRICT', 'RETURNING', 'RIGHT', 'ROLLBACK', 'ROW', 'ROWS', 'SAVEPOINT', 'SELECT', 'SET', 'TABLE', 'TEMP', 'TEMPORARY', 'THEN', 'TIES', 'TO', 'TRANSACTION', 'TRIGGER', 'UNBOUNDED', 'UNION', 'UNIQUE', 'UPDATE', 'USING', 'VACUUM', 'VALUES', 'VIEW', 'VIRTUAL', 'WHEN', 'WHERE', 'WINDOW', 'WITH', 'WITHOUT']


//quoteSqlite, sqlite之識別字: 只含文字(各語言之字母、數字、組合記號)、底線與錢字號(首字不為數字與錢字號)且不為關鍵字者原樣(同修前, 如users、使用者表), 其餘以雙引號包住(內含之雙引號加倍)
function quoteSqlite(name) {
    let s = typeof name === 'string' ? name : String(name)
    if (/^[\p{L}_][\p{L}\p{N}\p{M}_$]*$/u.test(s) && SQLITE_KEYWORDS.indexOf(s.toUpperCase()) < 0) {
        return s
    }
    return '"' + s.replace(/"/g, '""') + '"'
}


//escMysql, mysql與mariadb之字串字面值(反斜線跳脫, 規則同sequelize)
function escMysql(v) {
    return SqlString.escape(typeof v === 'string' ? v : String(v), null, 'mysql')
}


//escPg, postgres之字串字面值: 單引號加倍; 含反斜線者改用E'...'(反斜線與單引號皆跳脫), 使standard_conforming_strings為off時亦不變
function escPg(v) {
    let s = typeof v === 'string' ? v : String(v)
    if (s.indexOf('\\') >= 0) {
        return 'E\'' + s.replace(/\\/g, '\\\\').replace(/'/g, '\'\'') + '\''
    }
    return '\'' + s.replace(/'/g, '\'\'') + '\''
}


//escMssql, mssql之字串字面值: 單引號加倍(修前以addTicks刪去名稱內之引號, 名稱因而被改); 含非ASCII字元者加N前綴(Unicode字串), 其餘同修前
function escMssql(v) {
    let s = typeof v === 'string' ? v : String(v)
    // eslint-disable-next-line no-control-regex
    return (/^[\u0000-\u007f]*$/.test(s) ? '' : 'N') + '\'' + s.replace(/'/g, '\'\'') + '\''
}


exports.sqlite = {
    /**
   * Generates an SQL query that returns all foreign keys of a table.
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getForeignKeysQuery: function(tableName, schemaName) {
        return 'PRAGMA foreign_key_list(' + quoteSqlite(tableName) + ');'
    },
    quoteIdent: quoteSqlite,
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual primary key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isPrimaryKey: function (record) {
        return _.isObject(record) && _.has(record, 'primaryKey') && record.primaryKey === true
    }
}

exports.mysql = {
    //listsPrimaryKey, 外鍵查詢之結果是否逐欄列出主鍵約束(mysql、mariadb、mssql為是): 為是者, 欄有查詢結果而無主鍵之列即不是主鍵
    //(沒有主鍵之表, mysql把不可空之唯一鍵描述為主鍵, 以此分辨); sqlite之結果只有外鍵、postgres之結果只列各約束之第一欄, 兩者以欄位描述之primaryKey為準
    listsPrimaryKey: true,
    /**
   * Generates an SQL query that returns all foreign keys of a table.
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getForeignKeysQuery: function(tableName, schemaName) {
        return 'SELECT \
        K.CONSTRAINT_NAME as constraint_name \
      , K.CONSTRAINT_SCHEMA as source_schema \
      , K.TABLE_SCHEMA as source_table \
      , K.COLUMN_NAME as source_column \
      , K.REFERENCED_TABLE_SCHEMA AS target_schema \
      , K.REFERENCED_TABLE_NAME AS target_table \
      , K.REFERENCED_COLUMN_NAME AS target_column \
      , C.extra \
      , C.COLUMN_KEY AS column_key \
      FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS K \
      LEFT JOIN INFORMATION_SCHEMA.COLUMNS AS C \
        ON C.TABLE_NAME = K.TABLE_NAME AND C.COLUMN_NAME = K.COLUMN_NAME \
      WHERE \
        K.TABLE_NAME = ' + escMysql(tableName) + ' \
        AND K.CONSTRAINT_SCHEMA = ' + escMysql(schemaName) + ';'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual foreign key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isForeignKey: function(record) {
        return _.isObject(record) && _.has(record, 'extra') && record.extra !== 'auto_increment'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is a unique key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isUnique: function(record) {
        return _.isObject(record) && _.has(record, 'column_key') && record.column_key.toUpperCase() === 'UNI'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual primary key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isPrimaryKey: function(record) {
        return _.isObject(record) && _.has(record, 'constraint_name') && record.constraint_name === 'PRIMARY'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual serial/auto increment key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isSerialKey: function(record) {
        return _.isObject(record) && _.has(record, 'extra') && record.extra === 'auto_increment'
    }
}

exports.mariadb = exports.mysql

exports.postgres = {
    /**
   * Generates an SQL query that returns all foreign keys of a table.
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getForeignKeysQuery: function(tableName, schemaName) {
        return 'SELECT \
      o.conname AS constraint_name, \
      (SELECT nspname FROM pg_namespace WHERE oid=m.relnamespace) AS source_schema, \
      m.relname AS source_table, \
      (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = m.oid AND a.attnum = o.conkey[1] AND a.attisdropped = false) AS source_column, \
      (SELECT nspname FROM pg_namespace WHERE oid=f.relnamespace) AS target_schema, \
      f.relname AS target_table, \
      (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = f.oid AND a.attnum = o.confkey[1] AND a.attisdropped = false) AS target_column, \
      o.contype, \
      (SELECT d.adsrc AS extra FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON (a.attrelid, a.attnum) = (d.adrelid,  d.adnum) \ WHERE NOT a.attisdropped AND a.attnum > 0 AND a.attrelid = o.conrelid AND a.attnum = o.conkey[1]\ LIMIT 1) \
    FROM pg_constraint o \
    LEFT JOIN pg_class c ON c.oid = o.conrelid \
    LEFT JOIN pg_class f ON f.oid = o.confrelid \
    LEFT JOIN pg_class m ON m.oid = o.conrelid \
    WHERE o.conrelid = (SELECT oid FROM pg_class WHERE relname = ' + escPg(tableName) + ' LIMIT 1)'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual foreign key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isForeignKey: function(record) {
        return _.isObject(record) && _.has(record, 'contype') && record.contype === 'f'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is a unique key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isUnique: function(record) {
        return _.isObject(record) && _.has(record, 'contype') && record.contype === 'u'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual primary key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isPrimaryKey: function(record) {
        return _.isObject(record) && _.has(record, 'contype') && record.contype === 'p'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual serial/auto increment key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isSerialKey: function(record) {
        return _.isObject(record) && exports.postgres.isPrimaryKey(record) && (_.has(record, 'extra') &&
          _.startsWith(record.extra, 'nextval') &&
        _.includes(record.extra, '_seq') &&
        _.includes(record.extra, '::regclass'))
    },
    /**
   * Overwrites Sequelize's native method for showing all tables.
   * This allows custom schema support
   * @param {String} schema The schema to list all tables from
   * @return {String}
   */
    showTablesQuery: function(schema) {
        return 'SELECT table_name FROM information_schema.tables WHERE table_schema = ' + escPg(schema) + ' AND table_type LIKE \'%TABLE\' AND table_name != \'spatial_ref_sys\';'
    }
}

exports.mssql = {
    //listsPrimaryKey, 見mysql
    listsPrimaryKey: true,
    /**
   * Generates an SQL query that returns all foreign keys of a table.
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getForeignKeysQuery: function (tableName, schemaName) {
        return 'SELECT \
      ccu.table_name AS source_table, \
      ccu.constraint_name AS constraint_name, \
      ccu.column_name AS source_column, \
      kcu.table_name AS target_table, \
      kcu.column_name AS target_column, \
      tc.constraint_type AS constraint_type, \
      c.is_identity AS is_identity \
    FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc \
    INNER JOIN INFORMATION_SCHEMA.CONSTRAINT_COLUMN_USAGE ccu \
      ON ccu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME \
    LEFT JOIN INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS rc \
      ON ccu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME \
    LEFT JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu \
      ON kcu.CONSTRAINT_NAME = rc.UNIQUE_CONSTRAINT_NAME AND tc.CONSTRAINT_TYPE = \'FOREIGN KEY\' \
    INNER JOIN sys.COLUMNS c \
      ON c.name = ccu.column_name \
      AND c.object_id = OBJECT_ID(ccu.table_name) \
    WHERE ccu.table_name = ' + escMssql(tableName)
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual foreign key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isForeignKey: function (record) {
        return _.isObject(record) && _.has(record, 'constraint_type') && record.constraint_type === 'FOREIGN KEY'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual primary key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isPrimaryKey: function (record) {
        return _.isObject(record) && _.has(record, 'constraint_type') && record.constraint_type === 'PRIMARY KEY'
    },
    /**
   * Determines if record entry from the getForeignKeysQuery
   * results is an actual serial/auto increment key
   *
   * @param {Object} record The row entry from getForeignKeysQuery
   * @return {Bool}
   */
    isSerialKey: function (record) {
        return _.isObject(record) && exports.mssql.isPrimaryKey(record) && (_.has(record, 'is_identity') &&
      record.is_identity)
    }
}
