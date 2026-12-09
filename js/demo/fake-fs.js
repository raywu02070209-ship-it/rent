// 測試模式：資料只存在這個分頁的記憶體，重新整理就會回到初始狀態
const S = window.__seed || {};   // { "col/id": data }
const subs = [];
const mk = (path, data) => ({ id: path.split("/").pop(), exists: () => data !== undefined, data: () => data && JSON.parse(JSON.stringify(data)) });
const colDocs = (col, filters=[]) => Object.entries(S).filter(([k]) => k.split("/").length === 2 && k.startsWith(col + "/"))
  .filter(([k, v]) => filters.every(([f, op, val]) => op === "==" ? v[f] === val : op === "in" ? val.includes(v[f]) : true))
  .map(([k, v]) => mk(k, v));
const fire = () => subs.forEach(s => s.run());
export const initializeFirestore = () => ({});
export const collection = (fs, ...p) => ({ kind: "col", path: p.join("/"), filters: [] });
export const doc = (fs, ...p) => (fs && fs.kind === "col") ? { kind: "doc", path: fs.path + "/" + (p[0] || Math.random().toString(36).slice(2)) } : { kind: "doc", path: p.join("/") };
export const where = (f, op, v) => [f, op, v];
export const query = (c, ...w) => ({ ...c, filters: w });
export const onSnapshot = (r, cb) => { const s = { run: () => r.kind === "doc" ? cb(mk(r.path, S[r.path])) : cb({ docs: colDocs(r.path, r.filters), size: 0, empty: false }) }; subs.push(s); setTimeout(s.run, 0); return () => {}; };
export const getDocs = async c => { const d = colDocs(c.path, c.filters); return { docs: d, size: d.length, empty: !d.length }; };
export const getDoc = async r => mk(r.path, S[r.path]);
const merge = (a, b) => { const o = { ...(a || {}) }; for (const k in b){ o[k] = (b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) && o[k] && typeof o[k] === "object") ? merge(o[k], b[k]) : b[k]; } return o; };
export const setDoc = async (r, d, opt) => { S[r.path] = opt && opt.merge ? merge(S[r.path], d) : d; setTimeout(fire, 0); };
export const addDoc = async (c, d) => { const id = Math.random().toString(36).slice(2); S[c.path + "/" + id] = d; setTimeout(fire, 0); return { id }; };
export const deleteDoc = async r => { delete S[r.path]; setTimeout(fire, 0); };
export const writeBatch = () => { const ops = []; return { set: (r, d) => ops.push([r, d]), commit: async () => { ops.forEach(([r, d]) => S[r.path] = d); fire(); } }; };
