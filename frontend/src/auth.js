export function authHeader() {
  const token = localStorage.getItem('ADMIN_TOKEN') || '';
  return token ? { 'x-admin-token': token } : {};
}
export function setAdminToken(t) { localStorage.setItem('ADMIN_TOKEN', t || ''); }
export function getAdminToken() { return localStorage.getItem('ADMIN_TOKEN') || ''; }
