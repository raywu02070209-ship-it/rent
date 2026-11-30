// 測試模式：假登入（固定為管理員），不連線 Firebase
const user = { email: "demo@test.local", emailVerified: true, uid: "demo-admin", reload: async () => {}, getIdToken: async () => "t" };
export const getAuth = () => ({ currentUser: user, languageCode: "" });
export const onAuthStateChanged = (a, cb) => { setTimeout(() => cb(user), 10); return () => {}; };
export const signInWithEmailAndPassword = async () => ({ user });
export const createUserWithEmailAndPassword = async () => ({ user });
export const sendEmailVerification = async () => {};
export const sendPasswordResetEmail = async () => {};
export const signOut = async () => { location.reload(); };
export const setPersistence = async () => {};
export const browserLocalPersistence = {};
