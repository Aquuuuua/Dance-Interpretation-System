// Relative URLs use the Vite proxy; an explicit backend can be supplied when deployed elsewhere.
export const MOTION_BACKEND = (import.meta.env.VITE_MOTION_BACKEND || '').replace(/\/+$/, '')
export const MOTION_ASSET_BASE = MOTION_BACKEND + '/bvh'
