// Demo role switch only. Not authentication or an authorization boundary.
const key = 'manhattan-pms2-demo-role';
const users = {
  cs: { role: 'cs', name: 'QA Customer Service', label: 'Customer Service' },
  eng: { role: 'eng', name: 'QA Engineering', label: 'Engineering' },
  fin: { role: 'fin', name: 'QA Finance', label: 'Finance' },
};
export const demoUsers = Object.values(users);
export function getDemoUser() {
  const role = sessionStorage.getItem(key);
  return Object.hasOwn(users, role) ? users[role] : null;
}
export function chooseDemoUser(role) {
  if (Object.hasOwn(users, role)) sessionStorage.setItem(key, role);
  return getDemoUser();
}
export function clearDemoUser() { sessionStorage.removeItem(key); }
