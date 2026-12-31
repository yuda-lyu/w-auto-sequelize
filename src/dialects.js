
//let _ = Sequelize.Utils._;
let _ = require('lodash')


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


//escMysql, mysql與mariadb之字串字面值: 單引號加倍, 不以反斜線跳脫(sql_mode含NO_BACKSLASH_ESCAPES時反斜線只是一般字元);
//文字含反斜線者, 其字面值於兩種模式下之意義不同, 改以UTF-8之十六進位表示
function escMysql(v) {
    let s = typeof v === 'string' ? v : String(v)
    if (s.indexOf('\\') >= 0) {
        return '_utf8mb4 X\'' + Buffer.from(s, 'utf8').toString('hex') + '\''
    }
    return '\'' + s.replace(/'/g, '\'\'') + '\''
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


//PRECISION_SQL, 一張表各欄之精度與小數位之查詢, 至schema之值為止(postgres與mssql共用; 兩者之describeTable只給NUMERIC、DECIMAL而不含精度):
//檢視表與欄之名稱以大寫書寫(mssql之定序區分大小寫者只認大寫, postgres將未加引號者轉為小寫);
//postgres 15起小數位可為-1000至1000, 其檢視表以11位元之無號數表示負值(-3為2045), 故大於1000者減2048還原(mssql至多38, 不受影響)
const PRECISION_SQL = 'SELECT COLUMN_NAME AS column_name, NUMERIC_PRECISION AS numeric_precision, ' +
    'CASE WHEN NUMERIC_SCALE > 1000 THEN NUMERIC_SCALE - 2048 ELSE NUMERIC_SCALE END AS numeric_scale ' +
    'FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = '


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
    //(沒有主鍵之表, mysql把不可空之唯一鍵描述為主鍵, 以此分辨); sqlite之結果只有外鍵、postgres之結果於外鍵以外只列各約束之第一欄, 兩者以欄位描述之primaryKey為準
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
        ON C.TABLE_SCHEMA = K.TABLE_SCHEMA AND C.TABLE_NAME = K.TABLE_NAME AND C.COLUMN_NAME = K.COLUMN_NAME \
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
    //defaultSchema, 有此鍵者(postgres、mssql)為一個資料庫含多個schema之方言: 外鍵與精度查詢皆以schema加表名解析, 目標表在另一schema之外鍵連同schema寫出; 值為未給schema時之schema
    defaultSchema: 'public',
    /**
   * Generates an SQL query that returns all foreign keys of a table.
   *
   * 自動編號欄之預設值以pg_get_expr取得: PostgreSQL 12起pg_attrdef已無adsrc欄, 查詢會失敗;
   * 外鍵逐欄列出(conkey與confkey依次序一一對應), 其餘約束只列第一欄: 多欄之唯一約束若逐欄列出, 各欄會被寫成單獨唯一;
   * 次序: 外鍵在後, 其中各外鍵之第一欄在最後, 使同屬數個約束之欄以自己為首欄之外鍵為準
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
      (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = m.oid AND a.attnum = k.src AND a.attisdropped = false) AS source_column, \
      (SELECT nspname FROM pg_namespace WHERE oid=f.relnamespace) AS target_schema, \
      f.relname AS target_table, \
      (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = f.oid AND a.attnum = k.tgt AND a.attisdropped = false) AS target_column, \
      o.contype, \
      (SELECT pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS extra FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON (a.attrelid, a.attnum) = (d.adrelid,  d.adnum) \ WHERE NOT a.attisdropped AND a.attnum > 0 AND a.attrelid = o.conrelid AND a.attnum = k.src\ LIMIT 1) \
    FROM pg_constraint o \
    LEFT JOIN LATERAL unnest(CASE WHEN o.contype = \'f\' THEN o.conkey ELSE o.conkey[1:1] END, o.confkey) WITH ORDINALITY AS k(src, tgt, ord) ON true \
    LEFT JOIN pg_class c ON c.oid = o.conrelid \
    LEFT JOIN pg_class f ON f.oid = o.confrelid \
    LEFT JOIN pg_class m ON m.oid = o.conrelid \
    WHERE o.conrelid = (SELECT t.oid FROM pg_class t INNER JOIN pg_namespace n ON n.oid = t.relnamespace WHERE n.nspname = ' + escPg(schemaName) + ' AND t.relname = ' + escPg(tableName) + ') ORDER BY (o.contype = \'f\'), k.ord DESC, o.oid'
    },
    /**
   * 一張表各欄之精度與小數位, 見PRECISION_SQL
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getPrecisionQuery: function(tableName, schemaName) {
        return PRECISION_SQL + escPg(schemaName) + ' AND TABLE_NAME = ' + escPg(tableName)
    },
    /**
   * 一張表各欄之型別全名(陣列為元素型別加[]、使用者定義之型別為其名稱)與預設值原文: describeTable只給'ARRAY'、'USER-DEFINED'與刪去引號、轉型之預設值
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getColumnsQuery: function(tableName, schemaName) {
        return 'SELECT a.attname AS column_name, pg_catalog.format_type(a.atttypid, a.atttypmod) || repeat(\'[]\', a.attndims - 1) AS column_type, pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS column_default ' +
            'FROM pg_catalog.pg_attribute a ' +
            'INNER JOIN pg_catalog.pg_class t ON t.oid = a.attrelid ' +
            'INNER JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace ' +
            'LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum ' +
            'WHERE a.attnum > 0 AND NOT a.attisdropped AND n.nspname = ' + escPg(schemaName) + ' AND t.relname = ' + escPg(tableName)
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
    //defaultSchema, 見postgres(表清單已給各表之schema, 此為清單未給時之值)
    defaultSchema: 'dbo',
    /**
   * Generates an SQL query that returns all foreign keys of a table.
   *
   * 外鍵之目標取自sys.foreign_key_columns: 多欄外鍵逐欄一一對應, 目標為唯一索引(不是約束)者亦可取得; 物件一律以schema加名稱解析(只給名稱者只找得到使用者之預設schema)
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getForeignKeysQuery: function (tableName, schemaName) {
        return 'SELECT \
      ccu.TABLE_SCHEMA AS source_schema, \
      ccu.TABLE_NAME AS source_table, \
      ccu.CONSTRAINT_NAME AS constraint_name, \
      ccu.COLUMN_NAME AS source_column, \
      OBJECT_SCHEMA_NAME(fkc.referenced_object_id) AS target_schema, \
      OBJECT_NAME(fkc.referenced_object_id) AS target_table, \
      COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS target_column, \
      tc.CONSTRAINT_TYPE AS constraint_type, \
      c.is_identity AS is_identity \
    FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc \
    INNER JOIN INFORMATION_SCHEMA.CONSTRAINT_COLUMN_USAGE ccu \
      ON ccu.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND ccu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME \
    INNER JOIN sys.columns c \
      ON c.name = ccu.COLUMN_NAME \
      AND c.object_id = OBJECT_ID(QUOTENAME(ccu.TABLE_SCHEMA) + \'.\' + QUOTENAME(ccu.TABLE_NAME)) \
    LEFT JOIN sys.foreign_key_columns fkc \
      ON fkc.constraint_object_id = OBJECT_ID(QUOTENAME(ccu.CONSTRAINT_SCHEMA) + \'.\' + QUOTENAME(ccu.CONSTRAINT_NAME)) \
      AND fkc.parent_column_id = c.column_id \
    WHERE ccu.TABLE_SCHEMA = ' + escMssql(schemaName) + ' AND ccu.TABLE_NAME = ' + escMssql(tableName)
    },
    /**
   * 一張表各欄之精度與小數位, 見PRECISION_SQL
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getPrecisionQuery: function (tableName, schemaName) {
        return PRECISION_SQL + escMssql(schemaName) + ' AND TABLE_NAME = ' + escMssql(tableName)
    },
    /**
   * 一張表各欄之預設值原文: describeTable所給者已被刪去引號; 以sp_bindefault繫結之預設值沒有對應之約束, 其column_default為null
   *
   * @param  {String} tableName  The name of the table.
   * @param  {String} schemaName The name of the schema.
   * @return {String}            The generated sql query.
   */
    getColumnsQuery: function (tableName, schemaName) {
        return 'SELECT c.name AS column_name, dc.definition AS column_default ' +
            'FROM sys.columns c ' +
            'LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id ' +
            'WHERE c.default_object_id <> 0 AND c.object_id = OBJECT_ID(QUOTENAME(' + escMssql(schemaName) + ') + \'.\' + QUOTENAME(' + escMssql(tableName) + '))'
    },
    /**
   * 只列一個schema之表, 欄位同sequelize之表清單查詢(其結果由sequelize轉為{ tableName, schema })
   *
   * @param {String} schema The schema to list all tables from
   * @return {String}
   */
    showTablesQuery: function (schema) {
        return 'SELECT TABLE_NAME, TABLE_SCHEMA FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = \'BASE TABLE\' AND TABLE_SCHEMA = ' + escMssql(schema) + ';'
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
