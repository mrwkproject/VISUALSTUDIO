import {describe,expect,it} from 'vitest';import {createProject,deserializeProject,serializeProject} from './project';
describe('project format',()=>{it('round trips version one',()=>{const p=createProject('Test');expect(deserializeProject(serializeProject(p))).toMatchObject({version:1,name:'Test'})});it('rejects invalid projects',()=>expect(()=>deserializeProject('{"version":2}')).toThrow())});
