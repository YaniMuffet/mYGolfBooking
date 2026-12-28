import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
export class LocalDB{
 constructor(file=':memory:'){this.db=new DatabaseSync(file);this.db.exec(fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8'))}
 prepare(sql){const db=this.db;return {bind(...args){return {async all(){return {results:db.prepare(sql).all(...args)}},async first(){return db.prepare(sql).get(...args)||null},async run(){let r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}}},_exec(){const st=db.prepare(sql);if(/^\s*SELECT/i.test(sql))return {results:st.all(...args)};return {meta:{changes:Number(st.run(...args).changes)}}}}}}}
 async batch(stmts){this.db.exec('BEGIN IMMEDIATE');try{const r=stmts.map(s=>s._exec());this.db.exec('COMMIT');return r}catch(e){this.db.exec('ROLLBACK');throw e}}
}
