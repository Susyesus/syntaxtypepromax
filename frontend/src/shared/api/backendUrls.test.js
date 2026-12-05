// In production the frontend and the backend are on different hosts. A request
// to a relative /api/ path goes to the frontend's host, which answers with
// index.html and a 200, so nothing fails until the page reads the response.
// Every backend URL must start from API_BASE, directly or through authFetch,
// which adds it.

/* eslint-disable no-template-curly-in-string -- the samples below are source code, not templates */

const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '..', '..');

const sourceFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(js|jsx|ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.') ? [full] : [];
});

// Whole files are scanned, not lines, so a call split as `axios.get(` and then
// the URL on the next line is still caught.
const RELATIVE_API_CALL = /\b(?:axios(?:\.(?:get|post|put|patch|delete|head|request))?|fetch)\(\s*[`'"]\/api\//;
const RELATIVE_API_VARIABLE = /\b\w+\s*=\s*[`'"]\/api\//;

const flagged = (text) => [RELATIVE_API_CALL, RELATIVE_API_VARIABLE].some((pattern) => pattern.test(text));

const matchesIn = (pattern) => sourceFiles(SRC).flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8');
    return [...text.matchAll(new RegExp(pattern.source, 'g'))].map((match) => {
        const line = text.slice(0, match.index).split('\n').length;
        return `${path.relative(SRC, file)}:${line}: ${match[0].replace(/\s+/g, ' ')}`;
    });
});

test('the scan reads the app source', () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(50);
});

test('no axios or fetch call goes to a relative /api/ path', () => {
    expect(matchesIn(RELATIVE_API_CALL)).toEqual([]);
});

test('no relative /api/ path is stored for a later axios or fetch call', () => {
    expect(matchesIn(RELATIVE_API_VARIABLE)).toEqual([]);
});

test.each([
    "axios.get('/api/students', config)",
    'axios.delete(`/api/users/${id}`)',
    'await fetch("/api/topics")',
    'const response = await axios.get(\n    `/api/students/user/${userId}`,\n    config\n);',
    'profileEndpoint = `/api/students/user/${userId}`;',
    'const deleteEndpoint =\n    `/api/users/${id}`;',
])('the scan flags %p', (code) => {
    expect(flagged(code)).toBe(true);
});

test.each([
    'axios.get(`${API_BASE}/api/students`, config)',
    "authFetch('/api/classes/mine')",
    'url = apiUrl(`/api/leaderboards/global`)',
    "app.use('/api', proxy)",
    "if (path === '/api/x') {}",
])('the scan allows %p', (code) => {
    expect(flagged(code)).toBe(false);
});
