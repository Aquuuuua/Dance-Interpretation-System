<script setup>
import { ref } from 'vue'
defineProps({ title:String, subtitle:String, review:Boolean, busy:Boolean, closeLabel:{type:String,default:'关闭'}, closeable:{type:Boolean,default:true} })
defineEmits(['close'])
const element=ref(null)
defineExpose({element})
</script>

<template>
  <section ref="element" class="modal-panel wide action-asset-dialog" :class="{ 'result-review-panel':review }" role="dialog" aria-modal="true" :aria-label="title">
    <header class="modal-head">
      <slot name="heading"><div><div class="modal-title">{{ title }}</div><div v-if="subtitle" class="modal-subtitle">{{ subtitle }}</div></div></slot>
      <button v-if="closeable" type="button" class="modal-close" :aria-label="closeLabel" :disabled="busy" @click="$emit('close')">×</button>
    </header>
    <slot />
    <footer v-if="$slots.footer" class="modal-actions"><slot name="footer" /></footer>
  </section>
</template>

<style src="../assets/action-assets.css"></style>
