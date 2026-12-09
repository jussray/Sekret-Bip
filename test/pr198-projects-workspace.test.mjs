import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/screens/DevControlRoomWorkspace.tsx', import.meta.url), 'utf8');
test("projects tab registered", () => assert.ok((s=>s.includes("['overview','projects','missions'")&&s.includes("type Tab = 'overview' | 'projects'"))(source)));
test("founder authorization before project render", () => assert.ok((s=>s.indexOf("if(!isFounderProfile(profile))return")>=0&&s.indexOf("{tab==='projects'?<ProjectPortfolio/>:null}")>s.indexOf("if(!isFounderProfile(profile))return"))(source)));
test("public-only project links and status disclaimer", () => assert.ok((s=>s.includes("https://sekretbip.net")&&s.includes("https://jussbeautifulhair.com")&&s.includes("Release status not verified here"))(source)));
test("link errors handled", () => assert.ok((s=>s.includes("await Linking.openURL(url)")&&s.includes("Could not open the public project site."))(source)));
