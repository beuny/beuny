// Beuny 旗舰店 - 设计稿 API
// Cloudflare Pages Functions

import type { D1Database, R2Bucket } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  R2_IMAGES: R2Bucket;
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

// 获取订单的设计稿
export async function onRequestGet(context: { request: Request; env: Env }) {
  try {
    const url = new URL(context.request.url);
    const orderId = url.searchParams.get('orderId');
    
    if (!orderId) {
      return errorResponse('缺少 orderId 参数');
    }
    
    const env = context.env;
    const result = await env.DB.prepare(`
      SELECT * FROM design_drafts WHERE order_id = ? ORDER BY version DESC
    `).bind(orderId).all();
    
    return jsonResponse({ success: true, data: result.results });
  } catch (e) {
    console.error('Get designs error:', e);
    return errorResponse('服务器错误', 500);
  }
}

// 创建设计稿（设计师上传）
export async function onRequestPost(context: { request: Request; env: Env }) {
  try {
    const formData = await context.request.formData();
    const orderId = formData.get('orderId') as string;
    const version = parseInt(formData.get('version') as string || '1');
    const prompt = formData.get('prompt') as string | null;
    const file = formData.get('image') as File | null;
    
    if (!orderId || !file) {
      return errorResponse('缺少 orderId 或图片文件');
    }
    
    const env = context.env;
    const designId = crypto.randomUUID();
    const objectKey = `designs/${orderId}/${designId}.${file.type.split('/')[1] || 'png'}`;
    
    // 上传到 R2
    await env.R2_IMAGES.put(objectKey, file.stream(), {
      httpMetadata: { contentType: file.type },
    });
    
    const imageUrl = `${env.R2_IMAGES.publicUrl || 'https://beuny.online'}/${objectKey}`;
    
    await env.DB.prepare(`
      INSERT INTO design_drafts (id, order_id, version, image_url, prompt, is_confirmed)
      VALUES (?, ?, ?, ?, ?, FALSE)
    `).bind(designId, orderId, version, imageUrl, prompt).run();
    
    return jsonResponse({ success: true, data: { id: designId, imageUrl, version } });
  } catch (e) {
    console.error('Create design error:', e);
    return errorResponse('服务器错误', 500);
  }
}

// 确认设计稿（客户确认）
export async function onRequestPut(context: { request: Request; env: Env }) {
  try {
    const body = await context.request.json() as { designId: string; confirm: boolean };
    
    if (!body.designId) {
      return errorResponse('缺少 designId');
    }
    
    const env = context.env;
    
    // 先取消该订单其他设计稿的确认状态
    await env.DB.prepare(`
      UPDATE design_drafts SET is_confirmed = FALSE WHERE order_id = (
        SELECT order_id FROM design_drafts WHERE id = ?
      )
    `).bind(body.designId).run();
    
    // 设置当前为确认稿
    await env.DB.prepare(`
      UPDATE design_drafts SET is_confirmed = ? WHERE id = ?
    `).bind(body.confirm ? 1 : 0, body.designId).run();
    
    // 同步更新订单的 confirmed_design_url
    if (body.confirm) {
      const design = await env.DB.prepare('SELECT * FROM design_drafts WHERE id = ?').bind(body.designId).first();
      if (design) {
        await env.DB.prepare(`
          UPDATE orders SET confirmed_design_url = ?, status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP WHERE id = ?
        `).bind(design.image_url, design.order_id).run();
        
        await env.DB.prepare(`
          INSERT INTO order_status_logs (id, order_id, from_status, to_status, notes)
          VALUES (?, ?, ?, ?, ?)
        `).bind(crypto.randomUUID(), design.order_id, 'designing', 'confirmed', '客户确认设计方案').run();
      }
    }
    
    return jsonResponse({ success: true });
  } catch (e) {
    console.error('Confirm design error:', e);
    return errorResponse('服务器错误', 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { headers: corsHeaders() });
}