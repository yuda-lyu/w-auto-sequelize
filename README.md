# w-auto-sequelize
A wrapper for sequelize-auto.

Fork from: [sequelize-auto](https://github.com/sequelize/sequelize-auto)

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-auto-sequelize.svg?style=flat)](https://npmjs.org/package/w-auto-sequelize) 
[![license](https://img.shields.io/npm/l/w-auto-sequelize.svg?style=flat)](https://npmjs.org/package/w-auto-sequelize) 
[![npm download](https://img.shields.io/npm/dt/w-auto-sequelize.svg)](https://npmjs.org/package/w-auto-sequelize) 
[![npm download](https://img.shields.io/npm/dm/w-auto-sequelize.svg)](https://npmjs.org/package/w-auto-sequelize) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-auto-sequelize.svg)](https://www.jsdelivr.com/package/npm/w-auto-sequelize)

## 定位
依資料庫結構自動產生Sequelize模型檔之工具

## 何時用 / 不適用
- 適用:既有資料庫(mysql、mariadb、postgres、mssql、sqlite)要產生對應之Sequelize模型檔
- 適用:要取得各表之欄位型別、主鍵與外鍵資訊(resolve之`tables`與`foreignKeys`)
- 不適用:對資料表做新增、查詢、更新、刪除,請用`w-orm-reladb`
- 不適用:由模型反向建立或遷移資料表(本套件只讀取資料庫結構)

## API 一覽
<!-- wpt:api:start files=WAutoSequelize.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WAutoSequelize | [opt], [opt.database], [opt.username], [opt.password], [opt.dialect], [opt.directory], [opt.host], [opt.port], [opt.storage], [opt.schema], [opt.logging], [opt.logDetail], [opt.funLog] | 由指定資料庫生成各表的models資料 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-auto-sequelize
```

#### Example for generate:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-auto-sequelize/blob/master/g.mjs)]
```alias
import was from 'w-auto-sequelize'

//opt
let opt = {
    database: 'worm',
    username: 'username',
    password: 'password',
    dialect: 'mssql',
    directory: './models',
    host: 'localhost',
    port: 1433,
}

was(opt)
    .then((res) => {
        console.log(JSON.stringify(res, null, 4))
    })
    .catch((err) => {
        console.log(err)
    })

// then => {
//     "tables": {
//         "users": {
//             "id": {
//                 "type": "VARCHAR(50)",
//                 "allowNull": false,
//                 "defaultValue": null,
//                 "primaryKey": true,
//                 "autoIncrement": false,
//                 "comment": null,
//                 "foreignKey": {
//                     "source_table": "users",
//                     "constraint_name": "PK_users",
//                     "source_column": "id",
//                     "target_table": null,
//                     "target_column": null,
//                     "constraint_type": "PRIMARY KEY",
//                     "is_identity": false,
//                     "isPrimaryKey": true
//                 }
//             },
//             "name": {
//                 "type": "NVARCHAR(50)",
//                 "allowNull": true,
//                 "defaultValue": null,
//                 "primaryKey": false,
//                 "autoIncrement": false,
//                 "comment": null
//             },
//             "value": {
//                 "type": "FLOAT",
//                 "allowNull": true,
//                 "defaultValue": null,
//                 "primaryKey": false,
//                 "autoIncrement": false,
//                 "comment": null
//             }
//         }
//     },
//     "foreignKeys": {
//         "users": {
//             "id": {
//                 "source_table": "users",
//                 "constraint_name": "PK_users",
//                 "source_column": "id",
//                 "target_table": null,
//                 "target_column": null,
//                 "constraint_type": "PRIMARY KEY",
//                 "is_identity": false,
//                 "isPrimaryKey": true
//             }
//         }
//     }
// }
```

## 用法

以sqlite示範(資料庫驅動須另行安裝:`npm i sqlite3`):

```alias
import { Sequelize, DataTypes } from 'sequelize'
import was from 'w-auto-sequelize'

//建一個示範資料庫
let sq = new Sequelize({ dialect: 'sqlite', storage: './demo.sqlite', logging: false })
sq.define('users', {
    id: { type: DataTypes.STRING(50), primaryKey: true },
    name: DataTypes.STRING(50),
}, { freezeTableName: true, timestamps: false })
await sq.sync()
await sq.close()

//依資料庫結構產生模型檔至./models
//database、username、password、dialect、port皆必給; sqlite亦同: 帳密給任意非空字串, port給任意正整數
let res = await was({
    database: 'demo',
    username: 'u',
    password: 'p',
    port: 1,
    dialect: 'sqlite',
    storage: './demo.sqlite',
    directory: './models',
})
console.log(Object.keys(res.tables))
// => [ 'users' ]
```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-auto-sequelize/WAutoSequelize.html).

### Diagnostic output: `opt.logging`, `opt.logDetail` and `opt.funLog`

Everything this package prints goes through **one exit**: the shared diagnostic module of [wsemi](https://github.com/yuda-lyu/wsemi) (`getDiag`, wsemi 1.9.31 and later; its masking, summary and copy rules are documented there, and the options below behave as described for `getDiag`). By default that exit writes **nothing** while the run goes well, and only a fixed label and a short summary that holds **no SQL text, no table name, no error text of the back end and no path** when a step fails — the console of a service is often collected by a log system, and a driver error can carry the host, the login and file paths. The database user name, the password and (for sqlite) the database file path are **never** printed, not even in the detailed forms below (`opt.logDetail`, `opt.funLog`): they are replaced by `***`.

| Option | Default | Effect |
|---|---|---|
| `opt.logging` | `false` | `true` records the SQL that sequelize runs (table structure queries). By default only the kind of statement is printed (`sql { stmt: 'PRAGMA' }`); the full SQL needs `logDetail` or `funLog`. Anything other than `true` is ignored. |
| `opt.logDetail` | `false` | `true` prints the masked detail with its label: `console.log('sql', <full SQL>)` for `opt.logging`, `console.error(<label>, <masked copy of the error>)` for a failed step. It can show table names, host and driver text: **for debugging only**. Anything other than `true` is ignored. |
| `opt.funLog` | none | A function `(label, safe, detail)`. When given, diagnostic output goes **only** to it, the console is not written. `label` is the fixed label (`'sql'`, `'foreign keys catch'`, `'tables catch'`), `safe` the summary without personal data (`{ stmt }` for `'sql'`, `{ errType, errCode }` for the others), `detail` the full detail (the SQL string, or a copy of the error), with the user name, the password and the sqlite file path already replaced by `***`. `detail` of an error is a masked **copy**, bounded in size (see `maskDiagCopy` of wsemi): own properties (`original`, `parent`, `sql`, `parameters`, …), the stack and `cause` are copied, deep or large structures are cut, and functions, binary data and getters become markers; no code of yours (getters, custom `inspect`) is run to build it. Anything but a function is ignored; a function that throws, or returns a promise that rejects, never affects the run. |

What is printed by default:

| Where | Before (1.0.50 and earlier) | Now |
|---|---|---|
| every query sequelize runs | `Executing (default): SELECT name FROM …` with `console.log`, one line per query (11 lines for a database of two tables) | nothing; with `logging: true`: `sql { stmt: 'SELECT' }` per statement |
| the list of tables or the description of a table cannot be read (wrong host or login, unreachable file, …) | `console.error(err)`: the whole error, with the driver text, host and paths | `tables catch { errType: 'SequelizeConnectionError', errCode: 'SQLITE_CANTOPEN' }` with `console.error`: the error class and a machine code when there is one (the class is one of the sequelize connection and query error names, otherwise `Error`; the code is one of the listed names of system errors, sqlite `SQLITE_…`, mysql and mariadb `ER_…` and `PROTOCOL_…`, mssql `ELOGIN`, `ESOCKET`, … and a few listed numbers, PostgreSQL SQLSTATE such as `28P01`) |
| the foreign keys of a table cannot be read | `console.error(err)` | `foreign keys catch { errType, errCode }` with `console.error` |

```alias
// production: nothing on the console while it goes well, only a label and a summary when a step fails
let res = await was(opt)

// debugging: label and detail (SQL text, error copy), credentials masked
let resd = await was({ ...opt, logging: true, logDetail: true })

// forward everything to your own logger, masking what you must
let resf = await was({
    ...opt,
    logging: true,
    funLog: (label, safe, detail) => {
        logger.info({ label, safe }) // safe holds no personal data
        // `detail` has the full text (SQL, error): mask it before it leaves your process
    },
})
```

What is masked (the rules are those of `getDiagSecrets` and `maskDiagText` of wsemi): in the **diagnostic output** (`logDetail`, `funLog` detail) the password, `user:password`, the user name (on its own only when it has at least 3 characters) and, for sqlite, the database file path, each in the forms it takes in SQL text and URLs (as is, doubled single quotes, backslash escapes, URL encoded, …), any `scheme://user:password@host`, credential-like keys (`password`, `token`, `authorization`, …) and `Bearer` tokens. In a **rejection value or a thrown error** that comes from the back end or the file system (see below) only credentials are masked (the password with at least 4 characters, `user:password`, the credentials of a connection string): the user name on its own and the storage path are not masked there, so that `err.path` stays usable.

### Rejections and thrown errors

Every failure rejects the promise; none is only logged. The promise never stays pending and never resolves with an empty or partial result because a step failed (a database that simply has no tables is not a failure: it resolves `{ tables: {}, foreignKeys: {} }`).

| Failure | Rejection value |
|---|---|
| a required option is missing | the fixed string `need database`, `need username`, `need password`, `need dialect` or `need port` |
| `opt` cannot be read (an array, a function, a class instance, a revoked Proxy, …) | the fixed string `invalid opt: must be a readable object` |
| `opt.database`, `opt.username`, `opt.password`, `opt.host` or `opt.storage` is given but is not a string | the fixed string `invalid opt.<key>: must be a string` (the value is not echoed); `null`, `undefined` and `''` of the three required ones stay `need <key>` |
| `opt.schema` is given but is not a string with content (`''` included; whatever the dialect) | the fixed string `invalid opt.schema: must be a non-empty string`; raised before any connection is made, the value is not echoed |
| `opt.dialect` is not one of `mysql`, `mariadb`, `sqlite`, `postgres`, `mssql` | the fixed string `invalid opt.dialect: must be one of 'mysql', 'mariadb', 'sqlite', 'postgres', 'mssql'` |
| `opt.port` is given but is not an integer from 1 to 65535 (a number or a numeric string such as `'3306'` is accepted) | the fixed string `invalid opt.port: must be an integer from 1 to 65535` |
| `opt.directory` is given but is neither a string nor `null` (a number including `0` and `NaN`, a boolean including `false`, an object, …) | the fixed string `invalid opt.directory: must be a string`; raised before any connection is made, the value is not echoed |
| `opt.directory` or `opt.storage` contains a NUL character, or `opt.database` does when it is used as the path of the sqlite file (`opt.dialect` is `sqlite` and `opt.storage` is not given) | the fixed string `invalid opt.<key>: must not contain a NUL character`; raised before any connection is made, the value is not echoed |
| a table name cannot be used as a file name (it contains a path separator, is `.` or `..`, is empty, contains NUL, or, when the package runs on Windows, contains `<>:"\|?*` or a control character; judged by `isFileName` of wsemi (so the same database can pass on Linux and be rejected on Windows), on the name that would be written, so `camelCaseForFileName` is taken into account) | the fixed string `invalid table name: not usable as a file name (m of n tables, first at index i), no model file written`; the name itself is not echoed. The whole batch is rejected before the directory is created, so no file is written. Not checked when `opt.directory` is empty (only the result is returned) |
| the list of tables holds the same table name in more than one schema (mssql without `opt.schema`: its list covers every schema of the database; with `opt.schema`, and for the other dialects, the list covers one schema only) | the fixed string `invalid table list: the same table name is in more than one schema, no model file written`; the name itself is not echoed. Raised before the directory is created, and also when `opt.directory` is empty |
| the database driver package is missing, or sequelize throws while the instance is created | the exception, **rejected** (it used to be thrown synchronously), after `diag.err` |
| the list of tables cannot be read, a table cannot be described, or the foreign keys, the precision of the decimal columns or the default expressions cannot be read (wrong host or login, unreachable file, no permission, …) | the error of the back end (the first failing step stops the run; the foreign keys are read before the tables are described); no model file is written and the connection is closed. The diagnostic output (`tables catch`, `foreign keys catch`) is still written before the promise rejects |
| the precision query of postgres or mssql returns nothing for a decimal column (for example, the login may not see it) | the fixed string `invalid precision list: no precision found for a decimal column, no model file written`; the name of the column is not echoed |
| `opt.directory` cannot be created (it is an existing file, a parent of it is a file, no permission) | the error of the file system: `code` (`EEXIST`, `ENOTDIR`, `EACCES`, …) and `path` are kept, the message holds the system call and the path only |
| a model file cannot be written | the error of the file system. The files of the other tables are still written, and the promise rejects only after all of them have ended; when several files fail, the error is that of the first one in the order of the table names |

The promise settles (resolves or rejects) only **after the connection it opened has been closed**, so right afterwards a sqlite database file is no longer held by this package and can be deleted, moved or replaced (on Windows a file that is held open cannot). A sqlite file that cannot be opened at all holds nothing, so that rejection does not wait. (In 1.0.123 and earlier the promise could settle while the file was still held, and deleting it right away could fail with `EBUSY` or `EPERM` on Windows.)

The fixed strings are built by this package and are never altered. A value that comes from outside — the errors above, or the exception sequelize throws synchronously while the instance is created (for example a missing driver package; it is rejected, not thrown) — passes `diag.err` of wsemi before it is rejected: when it holds no credential it is the **same object**, otherwise it is a copy of the same class with the credentials replaced by `***` (the message, the stack and the own properties, for example the `path` of a model file whose name contains the password). The returned value of the promise has no per-item `err` field (`{ tables, foreignKeys }` only).

An empty `opt.directory` (`null` or `''`) means "do not create a directory and do not write model files": only the result is returned. No other value means that; when the option is not given, the default `./models` is used.

A relative `opt.directory`, and for sqlite a relative `opt.storage` (or `opt.database` when it is the path of the file), is resolved against the working directory **at the moment of the call**: a later `process.chdir` does not change which file is read or where the model files are written. `:memory:` stays the in-memory database of sqlite.

The table names in the returned `tables` and `foreignKeys` are sorted by character code (`B` before `a`), whatever the database and the timing of the queries; a name that looks like an integer (`10`) comes first, in numeric order, because JavaScript objects keep such keys that way. The columns of a table keep their order in the database, with two exceptions: columns whose names look like integers come first, in numeric order, for the same reason; and a column called `__proto__` comes last (for sqlite, such a table cannot be described at all, see "Not changed" below).

### Schemas (postgres and mssql)

`opt.schema` selects the schema whose tables are read. It applies to `postgres` and `mssql`; the other dialects ignore it.

| `opt.schema` | postgres | mssql |
|---|---|---|
| not given, or `null` | the tables of `public` | the tables of every schema; the same table name in two schemas rejects |
| a name | the tables of that schema | the tables of that schema |

A schema that does not exist, or has no tables, resolves with an empty result. A foreign key whose target table is in another schema is written with both names, `references: { model: { tableName: 't', schema: 's' }, key: 'id' }`, so that it cannot be taken for a table of the same name in its own schema; within one schema `model` is the table name. The model itself holds the table name only: when the tables are not in the default schema of the login, give `define: { schema: 's' }` to `new Sequelize(…)` before loading the models, or use `Model.schema('s')`.

### Decimal columns

| Column in the database | Type in the model file |
|---|---|
| `decimal(10,2)`, `dec(10,2)`, `numeric(10,2)` (any case and spacing) | `DataTypes.DECIMAL(10, 2)` |
| `decimal(5)`, `numeric(5)` | `DataTypes.DECIMAL(5)`; for postgres and mssql, which always report a scale, `DataTypes.DECIMAL(5, 0)` |
| `decimal(10,2) unsigned zerofill` (mysql, mariadb) | `DataTypes.DECIMAL(10, 2).UNSIGNED.ZEROFILL` |
| `numeric` without a precision (postgres) | `DataTypes.DECIMAL` |
| `decimal` without a precision (sqlite) | `DataTypes.DECIMAL` |
| `numeric` without a precision (sqlite) | `DataTypes.DOUBLE` |
| `numeric(2,-3)`, `numeric(3,5)` (postgres 15 or later) | `DataTypes.DECIMAL(2, -3)`, `DataTypes.DECIMAL(3, 5)` |

The describe step of sequelize does not give the precision for postgres and mssql, so one more query per table reads it, and only for a table that has such a column. The `type` in the returned `tables` holds the precision too (`NUMERIC(10,2)`), as it does for the other dialects.

```alias
try {
    let res = await was(opt)
}
catch (err) {
    // reading the tables or foreign keys failed, the output directory could not be created,
    // a model file could not be written, an option is missing or invalid, or a table name is not usable as a file name
}
```

### Default values

The rule: when a row is added with the model and the column is not given, the stored value is the one the database itself would store. For sqlite, postgres and mssql the default is judged by the text the database keeps for it, for postgres and mssql with one more query per table that has a default.

| Default in the database | sqlite | postgres | mssql |
|---|---|---|---|
| text or a number | a string: `'abc'`, `'5'` | the same | the same, without the outer parentheses and the `N` prefix |
| `NULL` | not written | not written | not written |
| a function, a keyword or an expression | `sequelize.literal('CURRENT_TIMESTAMP')`, `sequelize.literal('(1+2)')`, `sequelize.literal('x\'4142\'')` | `sequelize.fn('now')` for a name with `()`, otherwise `sequelize.literal('(1 + 2)')` | `sequelize.literal('getdate()')` |
| text or a number that would be stored as another value when it is written as a string | `sequelize.literal`, for example text in a `datetime`, JSON or floating point column, `1.50` in a text column | `sequelize.literal`, for example text in a `timestamp`, JSON or array column, a number with a fraction in an integer column | `sequelize.literal`, for example a number in a `money`, binary or `sql_variant` column, text in a `datetime2` column |
| cannot be sent with an `INSERT` | not written, see below | not written, see below | not written, see below |

A default that cannot be sent with an `INSERT` is left out, with a comment in the model file, and the column is written with `allowNull: true` so that sequelize lets the row through and the database fills the value in: `newsequentialid()` and a default bound with `sp_bindefault` (mssql), and an expression that holds `$name` or `$$` (sequelize would take it for a bind parameter). The returned `tables` keep the `allowNull` of the database.

The `defaultValue` in the returned `tables` is the content for text, `null` for `NULL` and the expression as the database keeps it for the rest.

For mysql and mariadb the default is judged by the shape of the text that sequelize gives: a name with `()` is `sequelize.fn`, a fixed date keyword in a date or time column and `b'101'` in a `bit(n)` column are `sequelize.literal`, everything else is a string. Text values and names in queries do not depend on the backslash as an escape character (`NO_BACKSLASH_ESCAPES`). mysql and mariadb are checked with the text of the queries and with given table descriptions, not against a real server.

### Other column types

| Column in the database | Type in the model file |
|---|---|
| `money` (sqlite, mssql) | `DataTypes.DECIMAL(19, 4)` |
| `smallmoney` | `DataTypes.DECIMAL(10, 4)` |
| `smalldatetime` | `DataTypes.DATE` |
| `float(7,4)`, `double(10,2)` (mysql, mariadb) | `DataTypes.FLOAT(7, 4)`, `DataTypes.DOUBLE(10, 2)`, with `.UNSIGNED` and `.ZEROFILL` when declared |
| `integer[]`, `varchar(20)[]`, `numeric(10,2)[]`, `uuid[]` (postgres) | `DataTypes.ARRAY(DataTypes.INTEGER)`, …; `integer[][]` is `DataTypes.ARRAY(DataTypes.ARRAY(DataTypes.INTEGER))` |
| `citext`, `geometry` (postgres) | `DataTypes.CITEXT`, `DataTypes.GEOMETRY` |
| `bit` (mssql), `bit(1)` (mysql, mariadb, sqlite) | `DataTypes.BOOLEAN` |
| `bit(n)`; `bit(1)` and `money` of postgres; an array of enum, bit, interval, range or `bytea` elements; another type made by a user or an extension | the name of the type, as a string |

`.UNSIGNED` and `.ZEROFILL` are written for mysql and mariadb only.

A **generated column of sqlite** is in the model file with a comment and `allowNull: true`. Do not give it a value: sqlite computes it, and refuses a row that has one.

A **foreign key of more than one column** has `references` on each of its columns. For a `serial` (postgres) or identity (mssql) primary key that is also a foreign key, both `autoIncrement: true` and `references` are written.

### Known limitations: default values and types

- mssql `datetime` and `smalldatetime`: sequelize sends a `Date` with a time zone offset, which SQL Server refuses for these two types (`Conversion failed when converting date and/or time from character string`). The default of the database works; a value has to be given as `sequelize.literal('\'2021-02-03T04:05:00\'')`. `datetime2` and `datetimeoffset` accept a `Date`.
- A type that is written as a string is not converted by sequelize. `bit(n)` of postgres takes and gives text of `0` and `1`; an array of enum, bit or interval elements can be added with `create` but not with `bulkCreate` (postgres rejects it), and `bytea[]` with neither.
- postgres, values that are read back in another form: `money` is text with a currency sign (`$7.50`), `interval` is an object (`{ days: 2 }`), the elements of a `numeric` array are strings, and a `Date` stored in a `timestamp` column without time zone comes back shifted by the offset of the local time zone (`timestamptz` does not).
- A `uuid` (postgres) or `uniqueidentifier` (mssql) column is written as `DataTypes.UUIDV4`, and an `interval` column of postgres as `DataTypes.INTEGER`. Rows can be read and added; a table cannot be created from such a model with `sync`.
- postgres: sequelize needs the package `pg-hstore` for a value in an `hstore` column.
- A generated column of the other dialects, an identity column of postgres, and a `boolean` column of postgres whose default is an expression are described by sequelize without a default. When such a column is `NOT NULL`, sequelize rejects a row without it (`notNull Violation`): change `allowNull` to `true` in the generated file.
- sqlite: a table with an index on an expression cannot be described by sequelize, and the run rejects.

### mariadb: one model per table (fixed after 1.0.125)

For mariadb, sequelize lists the tables as `{ tableName, schema }` objects. Up to 1.0.125 the package did not take the name out of them: all tables were merged into one `[object Object]` model (one file, holding the columns of one table only), no foreign keys were reported, and the promise still resolved. Now every table gets its own model file and its foreign keys, as with the other dialects. `schema` is not used: the mariadb table list is limited to `opt.database`. Model files written for mariadb by an earlier version have to be generated again; delete `[object Object].js`, it is not overwritten.

### Known limitation: a table without a primary key that has a column named `id`

The model file is written as the database describes the table, without a `primaryKey`. Sequelize itself refuses to load such a model (`A column called 'id' was added to the attributes of … but not marked with 'primaryKey: true'`). Give the table a primary key, or add `primaryKey: true` to that column in the generated file when its values are unique. Tables without a primary key whose columns have other names load normally, and Sequelize then assumes an `id` column of its own: call `Model.removeAttribute('id')` before querying.

### Breaking changes: default values, types, generated columns, relative paths (after 1.0.132)

Generate the model files again to get these changes. Columns that are not listed are written as before.

What is different in the model files, `defaultValue`:

| Column | Written before | Written now |
|---|---|---|
| mssql, a default that is a function, a keyword or an expression | `'(getdate())'` as a string; `newid()` was not written | `sequelize.literal('getdate()')`, `sequelize.literal('newid()')` |
| mssql, a default that is a number | `'((5))'` | `'5'` (`sequelize.literal('5.25')` in a `money`, binary or `sql_variant` column, and for a number with a fraction in an integer column) |
| mssql, a default that is `N'…'`, text that holds a quote, or text that looks like `now()` | `'(N…'`; the text without its quotes; `sequelize.fn` | the text |
| mssql, text in a `datetime`, `datetime2`, `smalldatetime` or `datetimeoffset` column, and in a `date` column when it is not `YYYY-MM-DD` | a string | `sequelize.literal` |
| mssql, `NULL`; `newsequentialid()`; a default bound with `sp_bindefault` | a string | not written; the last two with a comment and `allowNull: true` |
| sqlite, a keyword (`CURRENT_TIMESTAMP`, `TRUE`), an expression or `x'4142'` | a string (a date keyword in a date or time column: `sequelize.literal`) | `sequelize.literal` |
| sqlite, a function without arguments, such as `(random())` | `sequelize.fn('random')` | `sequelize.literal('(random())')` |
| sqlite, text in a `datetime`, `timestamp`, JSON or floating point column, and in a `date` column when it is not `YYYY-MM-DD`; a number such as `1.50` or `+3` in a text column; a number in a `blob` column | a string | `sequelize.literal` |
| postgres, an expression, a keyword or a function with arguments | the text without its quotes and casts, as a string | `sequelize.literal` with the expression |
| postgres, text that holds `'` or `::`, or looks like `now()` | the text without its quotes and from `::` on cut off; `sequelize.fn` | the text |
| postgres, text in a `timestamp`, JSON or array column; a number with a fraction in an integer column | a string | `sequelize.literal`, for text with the cast |
| mysql and mariadb, `b'101'` in a `bit(n)` column | a string | `sequelize.literal('b\'101\'')` |

What is different in the model files, `type`:

| Column | Written before | Written now |
|---|---|---|
| `money` (sqlite, mssql), `smallmoney`, `smalldatetime` | the name of the type, as a string | `DataTypes.DECIMAL(19, 4)`, `DataTypes.DECIMAL(10, 4)`, `DataTypes.DATE` |
| `float(M,D)`, `double(M,D)` of mysql and mariadb | `DataTypes.FLOAT`; the name of the type, as a string | `DataTypes.FLOAT(M, D)`, `DataTypes.DOUBLE(M, D)` |
| an array of postgres | `"ARRAY"` | `DataTypes.ARRAY(…)`, or the name of the type (`"mood[]"`) when its elements have no counterpart |
| a type of postgres made by a user or an extension that is not an enum | `DataTypes.ENUM()` | the name of the type, as a string; `DataTypes.CITEXT` and `DataTypes.GEOMETRY` for these two |
| `bit(1)` of postgres | `DataTypes.BOOLEAN` | `"BIT(1)"` |
| an integer or decimal column of sqlite declared with `UNSIGNED` or `ZEROFILL` | with `.UNSIGNED` and `.ZEROFILL` | without them |

And the rest:

- **postgres: every column of a foreign key of more than one column has `references`**, and `foreignKeys` holds each of them. Before, only the first column did.
- **`autoIncrement: true` is written once, as a boolean** (mssql, mysql, mariadb). Before, a line `autoIncrement: "true"` came with it.
- **postgres: a `serial` primary key that is also a foreign key has `autoIncrement: true`** and no `nextval(…)` default.
- **sqlite: generated columns are in the model files and in the returned `tables`** (see "Other column types" above). Before, they were not listed. What to do: code that writes every attribute of a model has to leave them out.
- **The returned `tables`**: `type` of an array of postgres is `INTEGER[]` instead of `ARRAY`, and that of a type made by a user is its name instead of `USER-DEFINED`; `defaultValue` of sqlite, postgres and mssql is the content of the text or the expression as the database keeps it (`((5))`, `'a'::text || 'b'`).
- **A relative `opt.directory` and a relative path of a sqlite file are resolved at the moment of the call.** Before, they were resolved when the file was opened or written. The messages of the file system for `opt.storage` hold the absolute path.
- **typescript (`typescript` option of the inner class, not available through this function)**: the types in `db.d.ts` follow the `type` of the column.

### Breaking changes: decimal precision, schemas, default values, `eslint` (after 1.0.131)

Generate the model files again to get these changes; nothing else has to be done unless a line says so.

- **`numeric(p,s)` is written as `DataTypes.DECIMAL(p, s)`, and `decimal(p,s)` keeps its precision.** Before, `numeric` was `DataTypes.DOUBLE` and `decimal` was `DataTypes.DECIMAL` without precision, for every dialect; `unsigned` and `zerofill` of mysql and mariadb were lost. What to do: code that checks values against the type of the model (such as `w-orm-reladb` and `w-orm-mdb`) now knows the scale, and can refuse a condition given as text, or a primary key, with more decimals than the column has (`'0.050'` for `numeric(10,2)`); give the value with at most that many decimals. For a `numeric` of postgres without a precision, which is `DataTypes.DECIMAL` now, give such a condition as a number: that code can take the missing scale as no decimals.
- **The `type` in the returned `tables` holds the precision for postgres and mssql** (`NUMERIC(10,2)`; before, `NUMERIC`). What to do: code that compares `type` with `NUMERIC` or `DECIMAL` has to compare the part before the parenthesis.
- **postgres 12 or later works.** Before, the foreign key query read a column of the system catalog that PostgreSQL 12 removed, and the run rejected with `column d.adsrc does not exist`.
- **postgres: the foreign keys, primary keys and serial columns are those of the table in the selected schema.** Before, a table of the same name in another schema could supply them.
- **mssql: tables outside the default schema of the login get their foreign keys and `autoIncrement`**, and a foreign key of more than one column pairs each column with its own target. Before, the former were missing, and every column of the latter could be written with the same `key`. The rows in the returned `foreignKeys` also hold `source_schema` and `target_schema` now.
- **postgres and mssql: a foreign key to a table in another schema is written as `model: { tableName, schema }`** (see "Schemas" above). Before, only the table name was written, which means the table of that name in the default schema. What to do: code that reads `references.model` of a loaded model as a string has to accept the object.
- **`opt.schema` is new**, for postgres and mssql (see "Schemas" above). Before, an `opt.schema` was ignored: a value that is not a string with content now rejects, and a name now selects the schema.
- **The default of a `bit(1)` column of sqlite and postgres is the value of the database.** Before, it was always written as `'0'`, even for `DEFAULT 1`.
- **`CURRENT_TIME`, `CURRENT_TIMESTAMP` and the other fixed keywords are written as `sequelize.literal('…')` for `time`, `time with time zone` and `smalldatetime` columns too**, and also inside one pair of parentheses. Before, they were strings there, and inserting a row with that default failed.
- **sqlite: a default written in double quotes, backticks or square brackets is its content** (`DEFAULT "abc"` is the text `abc`), as it is for sqlite itself. Before, the quotes were part of the text. `localtime` and `localtimestamp` are plain text in sqlite and are written as strings.
- **A length or a precision with leading zeros is written without them** (`varchar(010)` is `DataTypes.STRING(10)`). Before, `010` was an octal number or a syntax error in the model file.
- **`eslint` is no longer installed with this package.** What to do: a project that got `eslint` only through this package has to install it itself.

### Breaking changes: keys, order of the result, `opt.directory` (after 1.0.130)

- **`opt.directory` skips the writing only for `null` and `''`.** Before, every falsy value did, so a computed value that had become `0`, `false`, `NaN` or `0n` resolved without writing a file. Now these reject with `invalid opt.directory: must be a string`. What to do: pass `null` or `''` when no file is wanted (for example `directory: write ? dir : null` instead of `directory: write && dir`).
- **`opt.database` that is used as the path of the sqlite file rejects when it contains a NUL character**, as `opt.storage` already did: `invalid opt.database: must not contain a NUL character`. What to do: give a valid path.
- **`tables` and `foreignKeys` are sorted by table name** (see above). Before, the order was the order in which the queries happened to finish. What to do: nothing, unless the order was relied on; the content of each table is the same.
- **A primary key column that is also a foreign key is written with both `primaryKey: true` and `references`.** Before, `primaryKey: true` was missing for every such column of sqlite, and for such a column of postgres when it was not the first column of a composite primary key; sequelize then took the table as one without that key and could add an `id` column of its own. mysql, mariadb and mssql are not affected. What to do: generate the model files again, and remove a `primaryKey` or `removeAttribute('id')` that was added by hand.
- **The line `references: "[object Object]"` is gone from the model files of sqlite.** It stood before the real `references: { model, key }`, which overrode it, so the loaded model is the same.
- **A sqlite foreign key that leaves out the target column** (`REFERENCES parent`) **is written with the primary key of the parent table as `key`**, and `foreignKeys` holds it in `target_column`. Before, only `references: "[object Object]"` was written, which sequelize cannot use. When the parent table does not exist, has no primary key, or has a primary key with another number of columns (sqlite treats such a foreign key as an error too), no `references` is written. A column whose name is only white space is now recognized as well. What to do: generate the model files again.
- **The same table name in more than one schema rejects** (mssql; see the table above). Before, the tables were merged into one model and the promise resolved. What to do: give `opt.schema` (after 1.0.131), use a login that sees each table name once, or rename a table.
- **When a model file cannot be written, the promise rejects after all files have ended.** Before, it rejected at the first failure while other files were still being written. At most 16 files are written at the same time. What to do: nothing.

### Breaking changes: failures reject the promise

Before (1.0.52 and earlier) a failed step was only printed, and one failure never ended at all. Now every failure rejects (see above). What changes for users:

- **A failing table list, table description or foreign key query rejects.** Before, the promise resolved with empty or partial `tables` and `foreignKeys` — for a wrong host, login or an unreadable file, with `{ tables: {}, foreignKeys: {} }` — and the only trace of the failure was the diagnostic output; when only the foreign key query failed, the model files were still written, without `references`. Now the promise rejects with the error of the back end, no model file is written, and the connection is closed. The diagnostic output is unchanged (`tables catch` or `foreign keys catch` with `{ errType, errCode }` is written, or passed to `funLog`, before the promise rejects), so a log scraper keeps working. There is no option to restore the old behavior. A caller that did not handle a rejection now gets an `unhandledRejection`: add a `catch`.
- **A database without tables still resolves** `{ tables: {}, foreignKeys: {} }` — the caller can tell it from a failure.
- **`opt.directory` that cannot be created rejects.** For an existing file at that path (or a parent that is a file, no permission) the promise **never settled** before and Node.js reported an `unhandledRejection` (`EEXIST: file already exists, mkdir '…'` thrown inside a callback). Now it rejects with that file system error (`code`, `path`; the message holds the system call and the path only).
- **`opt.directory` that is given but is neither a string nor `null`** (a number, an object, `true`, …; since the version after 1.0.130 also `0` and `false`) rejects with `invalid opt.directory: must be a string` before any connection is made. Before, `path.resolve` threw inside a callback and the promise never settled.
- Downstream: `genModelsByDB` of `w-orm-reladb` returns this promise as it is, so it rejects in the same cases.

### Breaking changes: text from the database is only text; options are validated

Names, types, defaults, comments and enum values that come from the database are **data**: whatever they contain, they can no longer become code in a model file. Output for ordinary names and values is byte for byte the same as before (checked with a comparison over the existing fixtures and every type branch; the differences are the ones listed here). What changes for users:

- **Every piece of database text written into a model file goes through one function that makes a JavaScript string literal** (a thin wrapper of `cvJsStr` and `cvJsKey` of [wsemi](https://github.com/yuda-lyu/wsemi), which owns the escape rules; table and column names, camelCase names, foreign key targets, enum values, types that cannot be mapped, comments, defaults, `additional` values, `tableName`, `singular`, `plural`). Backslash, the quote in use, control characters (newline and NUL included), U+2028, U+2029, bidirectional controls and lone surrogates are escaped. Names that contain quotes are **not rejected**: they are written correctly. A table or a column called `__proto__` or `constructor` is kept in the model file and in the returned `tables` (it used to be lost or to change the prototype).
- **A default value is code only when it has the shape `identifier()`** (after 1.0.132 this holds for mysql and mariadb; for sqlite, postgres and mssql see "Default values" above) (the identifier holds only ASCII letters, digits, `_` and `$`; dots allowed, nothing inside the parentheses): it is written as `sequelize.fn('name')`, whatever the type of the column (`now()` is `sequelize.fn('now')`). The fixed keywords `current_timestamp`, `current_date`, `current_time`, `localtime` and `localtimestamp` (upper or lower case, by themselves or inside one pair of parentheses) are written as `sequelize.literal('…')` when the type of the column is `smalldatetime` or starts with `date`, `time` or `timestamp` (for sqlite, `localtime` and `localtimestamp` are not keywords and stay strings). **Everything else is a string, verbatim.** Before, a default whose text looked like `sequelize.x(…)` was written as code, surrounding double quotes were trimmed, a leading `N` was cut from any default, and the text went through the SQL escape: a default of `"abc"` is now `'"abc"'`, `Nancy` stays `Nancy`; only the mssql form `N'…'` loses its `N`. For sqlite a default that is a quoted literal (single quotes, double quotes, backticks or square brackets) is always text (`'x()'` is the string `x()`); the single quotes inside it are kept (sqlite's describe step used to delete them all). A default that contains a backslash (such as the path `C:\temp`) is written with the backslash escaped, so the model file holds the same text; before, it was written raw and `\t` became a tab when the model file was loaded.
- **`comment`, `autoIncrement` and the other attributes that are not the type no longer pass the type map**: a comment that reads `integer` is a string, not `DataTypes.INTEGER`. An empty declared type (sqlite) is written as `type: ""`.
- **Names in queries are escaped for the dialect** (foreign key queries, the table list of postgres with a schema, `PRAGMA` of sqlite): names with spaces, hyphens, dots, quotes or reserved words (`order`) work. mssql used to delete the quotes of a name and so asked for another table. Ordinary names give the same SQL as before.
- **Options are read once with `getOptReader` and never written back.** An unreadable `opt`, a `database`, `username`, `password`, `host` or `storage` that is given but is not a string, a `dialect` outside the five supported ones and a `port` that is not an integer from 1 to 65535 now reject with the fixed strings in the table above (the value is not echoed). A numeric string such as `'3306'` is still a valid `port` and is passed to sequelize as a number. A missing or empty `database`, `username`, `password`, `dialect` and `port` keep their `need <key>` strings.
- **A missing driver package no longer throws synchronously**: the exception is rejected like every other failure.
- **A failure while closing the connection is ignored**: it neither changes the result (the model files, or the error that was already found) nor becomes an `unhandledRejection` that ends the process.
- **A table name that cannot be a file name rejects the whole batch** (see the table above) instead of writing outside the output directory or failing in the middle of the batch.

Not changed, and reported here because they are limits of sequelize itself: for sqlite, sequelize cannot describe a column called `__proto__` or a table whose name contains a backtick, and the run rejects (nothing is written); two tables whose names differ only by case collide as files on Windows; with `camelCaseForFileName` two names can map to the same file; a mysql or mariadb text default that looks like `task()` is written as `sequelize.fn('task')`, because the description of these two does not tell text from a function; a table name whose file name with `.js` is longer than the file system allows (255 characters on Windows) passes the file name check but cannot be written (the run rejects with the file system error, after the files of the other tables were written).

### Breaking changes: shared diagnostic module (wsemi)

The diagnostic code of this package (`src/getDiag.mjs`) is replaced by the shared module of wsemi (`wsemi` must be 1.9.31 or later). What changes for users:

- **`opt.logDetail: true` prints the label too**: `console.log('sql', <full SQL>)` instead of the bare SQL string, `console.error('tables catch', <error copy>)` instead of the bare error object. A log scraper that matched the bare lines has to match the label.
- **The error copy is made by wsemi**: it is an `Error` (the class name is kept in `name`, so the console shows `Error [SequelizeConnectionError]: …`), with the stack, `original`, `parent` and other own properties; the prototype of your own classes is not carried over.
- **`errType` and `errCode` of the summary come from fixed lists**: `errType` is the sequelize class `name` (`SequelizeConnectionError`, `SequelizeAccessDeniedError`, …, instead of the constructor name `ConnectionError`) or `Error`; `errCode` is only a listed name (system errors, sqlite, mysql and mariadb, mssql, PostgreSQL SQLSTATE) or a listed mssql error number, no longer any text of a pattern or any integer below 100000.
- **The summary (`safe`) is no longer text-masked**: it holds only the fixed identifiers `stmt`, `errType` and `errCode`; any other key is dropped.
- **sqlite file paths are masked** in `logDetail` and `funLog` details (they were shown before).
- **Rejections and synchronous throws are credential-free** (see above); before, the back end error was passed on as it was.

### Breaking changes: diagnostic output (1.0.51)

Only what is printed changes. The value the returned promise resolves with, the model files that are written and the rejections (`need database`, `need username`, `need password`, `need dialect`, `need port`) are the same as before.

- The sequelize query log is off now: sequelize used its default logger (`console.log`) before. **To see the SQL again add `logging: true` and `logDetail: true`, or read it from `funLog`.** `logging: true` by itself prints only the kind of statement. It is passed to sequelize as a function (never as `true`), so the sequelize deprecation warning about `logging: true` cannot occur.

  ```alias
  // before (1.0.50 and earlier): the SQL of every query on the console, always
  was(opt)

  // now: the same output, asked for explicitly
  was({ ...opt, logging: true, logDetail: true })
  // or receive it yourself: funLog('sql', { stmt: 'SELECT' }, 'Executing (default): SELECT …')
  was({ ...opt, logging: true, funLog: (label, safe, detail) => { /* … */ } })
  ```
- The error objects that were written with `console.error` are now written as a label and a summary (`opt.logDetail: true` prints the label and a masked copy of the error object with its class name, message, stack and properties).
- In 1.0.51 a step that failed was still only reported, not rejected (as before). That has changed since: see "Breaking changes: failures reject the promise". If you relied on a log scraper that matched the former `console.error` text, match the label instead.
- The summary may name the error class and machine code (`errType`, `errCode`); they are program identifiers, not data.
- Not covered: a `Sequelize` instance passed as `database` (not documented; the option is a string) keeps its own logger, which this package cannot reach; `host` and the database name (other than a sqlite file path) are not credentials and can appear in `logDetail` and `funLog` details; a password of fewer than 4 characters is not masked in rejection values (it is in details); warnings that Node.js or a driver raises itself (for example a deprecation warning, `process.emitWarning`).