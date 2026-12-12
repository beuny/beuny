// Beuny 旗舰店 - 面料 API
// Cloudflare Pages Functions

import type { D1Database } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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

// 获取面料列表（支持按系列筛选）
export async function onRequestGet(context: { request: Request; env: Env }) {
  try {
    const url = new URL(context.request.url);
    const series = url.searchParams.get('series');
    const category = url.searchParams.get('category');
    const activeOnly = url.searchParams.get('active') !== 'false';
    
    const env = context.env;
    let query = 'SELECT * FROM fabrics WHERE 1=1';
    const params: unknown[] = [];
    
    if (activeOnly) {
      query += ' AND is_active = TRUE';
    }
    if (series) {
      query += ' AND series = ?';
      params.push(series);
    }
    if (category) {
      query += ' AND category = ?';
      params.push(category);
    }
    
    query += ' ORDER BY series, category, name';
    
    const result = await env.DB.prepare(query).bind(...params).all();
    
    return jsonResponse({ success: true, data: result.results });
  } catch (e) {
    console.error('Get fabrics error:', e);
    return errorResponse('服务器错误', 500);
  }
}

// 创建面料（管理员）
export async function onRequestPost(context: { request: Request; env: Env }) {
  try {
    const body = await context.request.json() as {
      name: string;
      category: string;
      series: 'light' | 'comfort' | 'luxury';
      color: string;
      pattern?: string;
      composition?: string;
      weightGsm?: number;
      pricePerMeter: number;
      stockMeters?: number;
      imageUrl?: string;
    };
    
    if (!body.name || !body.category || !body.series || !body.color || !body.pricePerMeter) {
      return errorResponse('缺少必填字段');
    }
    
    const env = context.env;
    const id = crypto.randomUUID();
    
    await env.DB.prepare(`
      INSERT INTO fabrics (id, name, category, series, color, pattern, composition, weight_gsm, price_per_meter, stock_meters, image_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, body.name, body.category, body.series, body.color,
      body.pattern || null, body.composition || null, body.weightGsm || null,
      body.pricePerMeter, body.stockMeters || 0, body.imageUrl || null
    ).run();
    
    return jsonResponse({ success: true, data: { id } });
  } catch (e) {
    console.error('Create fabric error:', e);
    return errorResponse('服务器错误', 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { headers: corsHeaders() });
}