<script setup>
defineProps({ model:String })
</script>
<template>
  <svg viewBox="0 0 80 100" fill="none" aria-hidden="true">
    <ellipse cx="40" cy="95" rx="23" ry="3" fill="#cbd5e1" opacity=".45"/>
    <g :transform="model === 'R1' ? 'translate(6 15) scale(.85)' : model === 'H2' ? 'translate(4 0) scale(.9 1)' : ''" stroke="#8392a5" stroke-width="1.5" stroke-linejoin="round">
      <rect x="31" y="5" width="18" height="19" rx="7" fill="#e3e9f0"/>
      <path d="M33 12h14v6H33z" fill="#34465e"/>
      <path d="M37 24h6v5h-6z" fill="#94a3b8"/>
      <path d="m27 29 26 0-3 30H30z" fill="#e5eaf1"/>
      <path d="M33 35h14v13H33z" :fill="model === 'R1' ? '#7599cd' : '#596c82'"/>
      <path d="m26 32-7 4-5 24 6 2 8-23M54 32l7 4 5 24-6 2-8-23" fill="#d4dce6"/>
      <circle cx="16" cy="64" r="5" fill="#65768a"/><circle cx="64" cy="64" r="5" fill="#65768a"/>
      <path d="M30 59h9l-3 29h-8zM41 59h9l2 29h-8z" fill="#d4dce6"/>
      <path d="M27 87h10v7H24zM43 87h10l3 7H43z" fill="#52647c"/>
      <circle cx="33" cy="73" r="3" fill="#65768a"/><circle cx="47" cy="73" r="3" fill="#65768a"/>
    </g>
  </svg>
</template>
