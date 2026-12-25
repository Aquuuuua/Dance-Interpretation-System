import { inject, reactive } from 'vue'
import { findDance } from './danceStore'
import { findProgram } from './programStore'
import { ACTION_SOURCES } from './actionSources'

export const workspaceTabKey = Symbol('workspace-tab-key')
export const workspaceTabs = reactive([{ path:'/workbench', name:'workbench', params:{}, dirty:false, titleOverride:'' }])
const labels = { workbench:'工作台', 'action-library':'动作库', 'music-library':'音乐库', 'map-library':'地图库', 'fixture-library':'灯具库', 'dance-library':'舞蹈库', 'program-library':'节目库', 'org-management':'组织与权限' }
export function openWorkspaceTab(route) {
  if (route.meta.standalone || !route.name || route.path === '/') return
  let tab = workspaceTabs.find(t => t.path === route.path)
  if (!tab) {
    tab = { path:route.path, target:route.fullPath, name:route.name, params:{...route.params}, dirty:false, titleOverride:'' }
    workspaceTabs.push(tab)
  } else if (route.name === 'motion-generator' || route.name === 'action-library') {
    tab.target = route.fullPath
  }
  return tab
}
export function workspaceTabTitle(tab) {
  if (tab.name === 'motion-generator') return ACTION_SOURCES[tab.params.source]?.label || ACTION_SOURCES.text.label
  if (tab.name === 'dance-edit') return '舞蹈 · ' + (tab.titleOverride || findDance(tab.params.id)?.name || '新建舞蹈')
  if (tab.name === 'program-edit') return '节目 · ' + (findProgram(tab.params.id)?.name || '新建节目')
  if (tab.name === 'map-editor') return '地图标注 · ' + tab.params.id
  if (tab.name === 'action-edit') return '新建动作'
  return labels[tab.name] || '页面'
}
export function useWorkspaceTabState() {
  const path = inject(workspaceTabKey, null)
  const find = () => workspaceTabs.find(tab => tab.path === path)
  return {
    markDirty() { const tab=find(); if(tab) tab.dirty=true },
    markSaved() { const tab=find(); if(tab) tab.dirty=false },
    setTitle(title) { const tab=find(); if(tab) tab.titleOverride=title },
  }
}
export function resetWorkspaceTabs() { workspaceTabs.splice(0, workspaceTabs.length, {path:'/workbench',name:'workbench',params:{},dirty:false,titleOverride:''}) }
