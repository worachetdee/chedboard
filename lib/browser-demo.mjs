import {createDemo} from './demo.mjs';
import {workspaceModel,changeWorkspace} from './workspace.mjs';

// The sample has one device and four distinct slugs. Keep them stable across reloads.
const projectId=(_device,path)=>path.split('/').at(-1);

export function createBrowserDemo() {
  let sample;
  function reset() {
    sample=createDemo(projectId);
    sample.settings.name='Demo';
  }
  reset();
  function model() {
    const snapshots=new Map([['local',sample.snapshot()]]);
    return workspaceModel(sample.settings,snapshots,projectId,{demo:true});
  }
  return function request(action,fields={}) {
    if (action==='reset-demo') reset();
    else if (action && action!=='refresh') {
      changeWorkspace(sample.settings,model(),{...fields,action});
    }
    // Match the server's response boundary. UI annotations must never mutate the sample.
    return structuredClone(model());
  };
}
