<script setup>
defineProps({ form:{type:Object,required:true}, disabled:Boolean, hint:{type:String,default:'对本次入库的所有动作统一生效'} })
const moveTags = ['有位移','无位移'], bodyTags = ['上肢','下肢','全身','头部']
</script>
<template>
  <fieldset class="action-import-settings" :disabled="disabled">
    <div class="settings-heading"><b>入库设置</b><small v-if="hint">{{ hint }}</small></div>
    <div class="settings-grid">
      <label class="settings-field"><span>位移</span><select v-model="form.moveTag" aria-label="位移"><option value="">未设置</option><option v-for="tag in moveTags" :key="tag">{{ tag }}</option></select></label>
      <label class="settings-field"><span>部位</span><select v-model="form.bodyTag" aria-label="部位"><option value="">未设置</option><option v-for="tag in bodyTags" :key="tag">{{ tag }}</option></select></label>
    </div>
  </fieldset>
</template>
<style scoped>
.action-import-settings { min-width:0; padding:0; margin:18px 0 0; border:0; color:var(--text); }.settings-heading { display:flex; align-items:baseline; flex-wrap:wrap; gap:6px; margin-bottom:14px; }.settings-heading b { font-size:14px; font-weight:600; }.settings-heading small { color:var(--ui-hint-color); font-size:var(--ui-hint-size,10px); font-weight:400; line-height:1.6; }.settings-grid { display:grid; grid-template-columns:1fr 1fr; gap:18px 16px; }.settings-field { display:flex; flex-direction:column; min-width:0; gap:8px; }.settings-field>span { color:var(--text-dim); font-size:12px; font-weight:600; }.settings-field select { width:100%; min-height:34px; box-sizing:border-box; padding:6px 10px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font:inherit; font-size:13px; }.action-import-settings select:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }.action-import-settings:disabled { opacity:.65; }@media(max-width:620px){.settings-grid{grid-template-columns:1fr}}
</style>
