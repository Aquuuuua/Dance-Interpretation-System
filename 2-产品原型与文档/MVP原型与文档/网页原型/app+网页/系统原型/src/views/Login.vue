<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { organizations, accounts, accountIdentityLabel } from '../lib/orgStore'
import { login } from '../lib/authStore'

const router = useRouter()
const selectedId = ref('')
const password = ref('')
const error = ref('')

function pick(a) {
  if (a.status !== '启用') return
  selectedId.value = a.id
  error.value = ''
}

function submit() {
  if (!selectedId.value) { error.value = '请选择一个账号'; return }
  if (!password.value.trim()) { error.value = '请输入密码'; return }
  const ok = login(selectedId.value)
  if (!ok) { error.value = '账号不可用，请联系组织负责人'; return }
  router.replace('/')
}
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <div class="login-brand">
        <div class="brandmark">S</div>
        <div>
          <b>赛会演艺系统</b>
          <span>Dance Show Console</span>
        </div>
      </div>

      <p class="login-hint">原型阶段用演示账号直接登录，正式版接入统一用户体系后走真实账号密码。</p>

      <div class="account-groups">
        <div class="account-group" v-if="accounts.some(a => !a.org)">
          <div class="group-label">平台</div>
          <div class="account-row" v-for="a in accounts.filter(x => !x.org)" :key="a.id"
            :class="{ selected: selectedId === a.id, disabled: a.status !== '启用' }" @click="pick(a)">
            <span class="account-name">{{ a.name }}</span>
            <span class="badge accent">{{ accountIdentityLabel(a) }}</span>
            <span class="badge warn" v-if="a.status !== '启用'">已禁用</span>
          </div>
        </div>
        <div class="account-group" v-for="o in organizations" :key="o.id">
          <div class="group-label">{{ o.name }}</div>
          <div class="account-row" v-for="a in accounts.filter(x => x.org === o.id)" :key="a.id"
            :class="{ selected: selectedId === a.id, disabled: a.status !== '启用' }" @click="pick(a)">
            <span class="account-name">{{ a.name }}</span>
            <span class="badge accent">{{ accountIdentityLabel(a) }}</span>
            <span class="badge warn" v-if="a.status !== '启用'">已禁用</span>
          </div>
        </div>
      </div>

      <div class="field">
        <label>密码</label>
        <input type="password" v-model="password" placeholder="演示环境任意输入即可" @keyup.enter="submit">
      </div>
      <div class="field-error" v-if="error">{{ error }}</div>
      <button class="btn primary login-btn" @click="submit">登录</button>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh; display: flex; align-items: center; justify-content: center;
  background: var(--bg-grad); padding: 24px;
}
.login-card {
  width: 420px; max-width: 100%; background: var(--panel); border: 1px solid var(--border);
  border-radius: var(--ui-radius, 4px); box-shadow: var(--shadow); padding: 24px;
}
.login-brand { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.login-brand .brandmark {
  width: 34px; height: 34px; border-radius: var(--ui-radius, 4px); flex-shrink: 0;
  display:flex; align-items:center; justify-content:center;
  background: var(--accent); color: #fff; font-size: 15px; font-weight: 800;
}
.login-brand b { display: block; font-size: 16px; font-weight: 800; color: var(--text); }
.login-brand span { margin-top: 3px; font-size: 11px; color: var(--text-faint); font-weight: 600; }
.login-hint { font-size: 11.5px; color: var(--text-faint); line-height: 1.55; margin: 0 0 14px; }
.account-groups { max-height: 260px; overflow-y: auto; margin-bottom: 14px; display: flex; flex-direction: column; gap: 10px; }
.group-label { font-size: 11px; font-weight: 700; color: var(--text-faint); margin-bottom: 4px; }
.account-row {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: var(--ui-radius, 4px);
  border: 1px solid var(--border); margin-bottom: 5px; cursor: pointer; transition: background .15s ease, border-color .15s ease;
}
.account-row:hover { background: var(--panel-2); }
.account-row.selected { background: var(--accent-soft); border-color: var(--blue-line, var(--accent)); }
.account-row.disabled { opacity: .5; cursor: not-allowed; }
.account-name { font-size: 13px; font-weight: 700; color: var(--text); flex: 1; }
.field-error { margin: -6px 0 10px; color: var(--danger); font-size: 12px; }
.login-btn { margin-top: 4px; }
</style>
