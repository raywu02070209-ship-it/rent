// 測試模式：上傳的簽名／照片只放在瀏覽器記憶體
export const getStorage = () => ({});
export const ref = (s, p) => ({ p });
const store = {};
export const uploadBytes = async (r, blob) => { store[r.p] = URL.createObjectURL(blob); };
export const getDownloadURL = async r => store[r.p] || "";
export const deleteObject = async () => {};
