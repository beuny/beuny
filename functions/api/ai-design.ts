// Beuny 旗舰店 - AI 设计生成 API
// Cloudflare Pages Functions + Workers AI

import type { D1Database, Ai } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  AI: Ai;
  R2_IMAGES?: any;
}

interface DesignGenerateRequest {
  // 基础参数
  orderId?: string;
  prompt?: string;
  
  // 风格参数（来自定制表单第 3 步）
  series: 'light' | 'comfort' | 'luxury';
  colors: string[];
  occasions: string[];
  garmentType: 'top' | 'bottom' | 'dress';
  
  // 可选：参考图（base64 或 URL）
  referenceImage?: string;
  
  // 生成参数
  width?: number;
  height?: number;
  steps?: number;
  guidance?: number;
  seed?: number;
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

// 根据风格参数构建提示词
function buildStylePrompt(params: Pick<DesignGenerateRequest, 'series' | 'colors' | 'occasions' | 'garmentType'> & { prompt?: string }): string {
  const seriesMap = {
    light: 'lightweight breathable summer clothing, airy fabrics, sheer materials, delicate draping',
    comfort: 'comfortable daily wear, soft natural fabrics, relaxed fit, versatile styling',
    luxury: 'luxury couture, premium fabrics, exquisite craftsmanship, masterpiece tailoring, heirloom quality'
  };
  
  const colorMap: Record<string, string> = {
    neutral: 'neutral tones, beige, cream, gray, white',
    warm: 'warm palette, sand, terracotta, amber, rust',
    cool: 'cool tones, sage, slate, navy, ice blue',
    earth: 'earth tones, olive, brown, ochre, moss',
    pastel: 'pastel palette, soft pink, lavender, mint, peach',
    dark: 'dark sophisticated tones, charcoal, midnight, deep navy'
  };
  
  const occasionMap: Record<string, string> = {
    daily: 'office commute, professional',
    travel: 'travel resort, vacation',
    formal: 'formal event, evening',
    home: 'loungewear, cozy home',
    sport: 'active, yoga, movement',
    wedding: 'wedding ceremony, celebration'
  };
  
  const garmentMap = {
    top: 'blouse, shirt, top, upper garment',
    bottom: 'pants, skirt, trousers, lower garment',
    dress: 'dress, one-piece, full garment'
  };
  
  const parts = [
    'Professional fashion design sketch, technical flat drawing style',
    seriesMap[params.series],
    garmentMap[params.garmentType],
    params.colors.map(c => colorMap[c]).filter(Boolean).join(', '),
    params.occasions.map(o => occasionMap[o]).filter(Boolean).join(', '),
    'clean lines, precise proportions, fashion illustration',
    'white background, high detail, 8k resolution'
  ];
  
  if (params.prompt) {
    parts.unshift(params.prompt);
  }
  
  return parts.filter(Boolean).join(', ');
}

// 生成设计图
export async function onRequestPost(context: { request: Request; env: Env }) {
  try {
    const body = await context.request.json() as DesignGenerateRequest;
    
    if (!body.series || !['light', 'comfort', 'luxury'].includes(body.series)) {
      return errorResponse('series 必须是 light/comfort/luxury');
    }
    if (!body.garmentType || !['top', 'bottom', 'dress'].includes(body.garmentType)) {
      return errorResponse('garmentType 必须是 top/bottom/dress');
    }
    
    const env = context.env;
    
    // 构建提示词
    const prompt = buildStylePrompt(body);
    
    // 调用 Workers AI 文生图 (使用内置 Stable Diffusion)
    let aiResponse;
    try {
      aiResponse = await env.AI.run(
        '@cf/stabilityai/stable-diffusion-xl-base-1.0',
        {
          prompt,
          negative_prompt: 'blurry, low quality, distorted, bad anatomy, extra limbs, watermark, text, logo, signature, ugly, deformed',
          width: body.width || 768,
          height: body.height || 1024,
          steps: body.steps || 20,
          guidance: body.guidance || 7.5,
          seed: body.seed || Math.floor(Math.random() * 1000000),
        }
      );
    } catch (aiError) {
      console.error('Workers AI error:', aiError);
      // Return actual error for debugging
      return errorResponse(`AI error: ${aiError instanceof Error ? aiError.message : String(aiError)}`, 503);
    }
    
    // aiResponse 是 ArrayBuffer (图片二进制)
    const imageBuffer = aiResponse as ArrayBuffer;
    const imageBase64 = btoa(String.fromCharCode(...new Uint8Array(imageBuffer)));
    
    // 如果有 orderId，保存到数据库
    let designId: string | null = null;
    if (body.orderId) {
      designId = crypto.randomUUID();
      await env.DB.prepare(`
        INSERT INTO design_drafts (id, order_id, version, image_url, prompt, is_confirmed)
        VALUES (?, ?, ?, ?, ?, FALSE)
      `).bind(
        designId,
        body.orderId,
        1,
        `data:image/png;base64,${imageBase64}`,
        prompt
      ).run();
    }
    
    return jsonResponse({
      success: true,
      data: {
        designId,
        imageBase64: `data:image/png;base64,${imageBase64}`,
        prompt,
        parameters: {
          width: body.width || 768,
          height: body.height || 1024,
          steps: body.steps || 20,
          guidance: body.guidance || 7.5,
          seed: body.seed,
        }
      }
    });
  } catch (e) {
    console.error('AI design generation error:', e);
    return errorResponse('AI 设计生成失败，请重试', 500);
  }
}

// 批量生成多个变体
export async function onRequestPut(context: { request: Request; env: Env }) {
  try {
    const body = await context.request.json() as DesignGenerateRequest & { variantCount?: number };
    const count = Math.min(body.variantCount || 4, 8);
    
    const variants = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const seed = body.seed ? body.seed + i : Math.floor(Math.random() * 1000000);
        let aiResponse;
        try {
          aiResponse = await context.env.AI.run(
            '@cf/stabilityai/stable-diffusion-xl-base-1.0',
            {
              prompt: buildStylePrompt(body),
              negative_prompt: 'blurry, low quality, distorted, bad anatomy, extra limbs, watermark, text, logo, signature, ugly, deformed',
              width: body.width || 768,
              height: body.height || 1024,
              steps: body.steps || 20,
              guidance: body.guidance || 7.5,
              seed,
            }
          );
        } catch (aiError) {
          console.error('Workers AI error:', aiError);
          return { error: aiError instanceof Error ? aiError.message : String(aiError) };
        }
        const imageBuffer = aiResponse as ArrayBuffer;
        return `data:image/png;base64,${btoa(String.fromCharCode(...new Uint8Array(imageBuffer)))}`;
      })
    );
    
    // Filter out failed generations
    const validVariants = variants.filter(v => v !== null);
    if (validVariants.length === 0) {
      return errorResponse('AI 服务暂时不可用，请稍后重试', 503);
    }
    
    return jsonResponse({ success: true, data: { variants } });
  } catch (e) {
    console.error('Batch generation error:', e);
    return errorResponse('批量生成失败', 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { headers: corsHeaders() });
}