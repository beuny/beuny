// Beuny 旗舰店 - 订单 API
// Cloudflare Pages Functions

import type { D1Database, R2Bucket } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  R2_IMAGES: R2Bucket;
  R2_MODELS: R2Bucket;
  R2_PATTERNS: R2Bucket;
  SITE_URL: string;
}

interface OrderRequest {
  // 基本信息
  name: string;
  phone: string;
  email?: string;
  address: string;
  
  // 身材数据
  garmentType: 'top' | 'bottom' | 'dress';
  height: number;
  weight: number;
  chest?: number;
  waist?: number;
  shoulder?: number;
  sleeve?: number;
  backLength?: number;
  armhole?: number;
  hip?: number;
  thigh?: number;
  outseam?: number;
  inseam?: number;
  dressLength?: number;
  
  // 风格偏好
  series: 'light' | 'comfort' | 'luxury';
  colors: string[];
  occasions: string[];
  specialRequests?: string;
}

function generateId(): string {
  return crypto.randomUUID();
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

function errorResponse(message: string, status = 400) {
  return jsonResponse({ success: false, error: message }, status);
}

// 创建/获取用户
async function getOrCreateUser(env: Env, data: Pick<OrderRequest, 'name' | 'phone' | 'email' | 'address'>) {
  let user = await env.DB.prepare('SELECT * FROM users WHERE phone = ?').bind(data.phone).first();
  
  if (!user) {
    const userId = generateId();
    await env.DB.prepare(
      'INSERT INTO users (id, name, phone, email, address) VALUES (?, ?, ?, ?, ?)'
    ).bind(userId, data.name, data.phone, data.email || null, data.address).run();
    user = { id: userId, ...data };
  } else {
    // 更新地址等信息
    await env.DB.prepare(
      'UPDATE users SET name = ?, email = ?, address = ?, updated_at = CURRENT_TIMESTAMP WHERE phone = ?'
    ).bind(data.name, data.email || null, data.address, data.phone).run();
  }
  
  return user;
}

// 创建/更新版型档案
async function upsertBodyProfile(env: Env, userId: string, data: OrderRequest) {
  const profileId = generateId();
  const garmentType = data.garmentType;
  
  // 准备字段
  const fields = [
    'id', 'user_id', 'garment_type',
    'height', 'weight',
    'chest', 'waist', 'shoulder', 'sleeve', 'back_length', 'armhole',
    'hip', 'thigh', 'outseam', 'inseam', 'dress_length',
    'notes'
  ];
  
  const values = [
    profileId, userId, garmentType,
    data.height, data.weight,
    data.chest ?? null, data.waist ?? null, data.shoulder ?? null, data.sleeve ?? null, data.backLength ?? null, data.armhole ?? null,
    data.hip ?? null, data.thigh ?? null, data.outseam ?? null, data.inseam ?? null, data.dressLength ?? null,
    data.specialRequests ?? null
  ];
  
  const placeholders = fields.map(() => '?').join(', ');
  
  await env.DB.prepare(`
    INSERT INTO body_profiles (${fields.join(', ')})
    VALUES (${placeholders})
    ON CONFLICT(user_id, garment_type) DO UPDATE SET
      height = excluded.height,
      weight = excluded.weight,
      chest = excluded.chest,
      waist = excluded.waist,
      shoulder = excluded.shoulder,
      sleeve = excluded.sleeve,
      back_length = excluded.back_length,
      armhole = excluded.armhole,
      hip = excluded.hip,
      thigh = excluded.thigh,
      outseam = excluded.outseam,
      inseam = excluded.inseam,
      dress_length = excluded.dress_length,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `).bind(...values).run();
  
  return profileId;
}

// 计算预估价格和工期
function calculateEstimates(series: string) {
  const estimates = {
    light: { min: 180000, max: 380000, days: 10 },      // ¥1,800-3,800, 10天
    comfort: { min: 280000, max: 580000, days: 15 },    // ¥2,800-5,800, 15天
    luxury: { min: 680000, max: 1880000, days: 25 },    // ¥6,800-18,800, 25天
  };
  return estimates[series as keyof typeof estimates] || estimates.light;
}

// 创建订单
export async function onRequestPost(context: { request: Request; env: Env }) {
  try {
    const body = await context.request.json() as OrderRequest;
    
    // 验证必填字段
    if (!body.name || !body.phone || !body.address) {
      return errorResponse('姓名、手机号、收货地址为必填项');
    }
    if (!/^1[3-9]\d{9}$/.test(body.phone)) {
      return errorResponse('手机号格式不正确');
    }
    if (!body.series || !['light', 'comfort', 'luxury'].includes(body.series)) {
      return errorResponse('请选择系列');
    }
    
    const env = context.env;
    const user = await getOrCreateUser(env, {
      name: body.name,
      phone: body.phone,
      email: body.email,
      address: body.address,
    });
    
    const profileId = await upsertBodyProfile(env, user.id as string, body);
    
    const { min, max, days } = calculateEstimates(body.series);
    const orderId = generateId();
    
    await env.DB.prepare(`
      INSERT INTO orders (
        id, user_id, body_profile_id, series, colors, occasions, special_requests,
        estimated_price_min, estimated_price_max, estimated_timeline_days, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `).bind(
      orderId,
      user.id,
      profileId,
      body.series,
      JSON.stringify(body.colors || []),
      JSON.stringify(body.occasions || []),
      body.specialRequests || null,
      min, max, days
    ).run();
    
    // 记录状态日志
    await env.DB.prepare(`
      INSERT INTO order_status_logs (id, order_id, from_status, to_status, notes)
      VALUES (?, ?, ?, ?, ?)
    `).bind(generateId(), orderId, null, 'pending', '订单创建').run();
    
    return jsonResponse({
      success: true,
      data: {
        orderId,
        userId: user.id,
        profileId,
        estimatedPrice: { min, max },
        estimatedTimelineDays: days,
        message: '订单提交成功，设计师将在 24 小时内联系您确认方案'
      }
    });
  } catch (e) {
    console.error('Create order error:', e);
    return errorResponse('服务器错误，请稍后重试', 500);
  }
}

// 获取订单列表（用户查看）
export async function onRequestGet(context: { request: Request; env: Env }) {
  try {
    const url = new URL(context.request.url);
    const phone = url.searchParams.get('phone');
    const orderId = url.searchParams.get('id');
    
    if (!phone && !orderId) {
      return errorResponse('请提供手机号或订单 ID');
    }
    
    const env = context.env;
    let orders;
    
    if (orderId) {
      orders = await env.DB.prepare(`
        SELECT o.*, u.name, u.phone, u.email, u.address
        FROM orders o
        JOIN users u ON o.user_id = u.id
        WHERE o.id = ?
      `).bind(orderId).all();
    } else {
      orders = await env.DB.prepare(`
        SELECT o.*, u.name, u.phone, u.email, u.address
        FROM orders o
        JOIN users u ON o.user_id = u.id
        WHERE u.phone = ?
        ORDER BY o.created_at DESC
      `).bind(phone).all();
    }
    
    // 解析 JSON 字段
    const formatted = (orders.results || []).map(o => ({
      ...o,
      colors: JSON.parse(o.colors as string || '[]'),
      occasions: JSON.parse(o.occasions as string || '[]'),
    }));
    
    return jsonResponse({ success: true, data: formatted });
  } catch (e) {
    console.error('Get orders error:', e);
    return errorResponse('服务器错误', 500);
  }
}

// OPTIONS 预检
export async function onRequestOptions() {
  return new Response(null, { headers: corsHeaders() });
}