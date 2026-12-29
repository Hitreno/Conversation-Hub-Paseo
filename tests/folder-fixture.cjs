const fs=require('node:fs'),ts=require('typescript');
function load(path,imports={}){const m={exports:{}};new Function('exports','require',ts.transpileModule(fs.readFileSync(require.resolve(path),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(m.exports,n=>imports[n]);return m.exports;}
const model=load('../shared/model.ts');
module.exports={load,model,...load('../shared/folder-view.ts',{'./model':model}),...load('../shared/folder-order.ts',{'./model':model}),...load('../shared/popover.ts'),FolderActions:'FolderActions',FolderControlsContext:{Provider:'FolderControlsProvider'}};
