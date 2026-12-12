// Beuny 旗舰店 - AI 版型尺寸算法 API
// Cloudflare Pages Functions + Workers AI (LLM)

import type { D1Database, Ai } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  AI: Ai;
}

interface PatternCalculateRequest {
  // 身材数据
  measurements: {
    height: number;      // 身高 cm
    weight: number;      // 体重 kg
    chest?: number;      // 胸围 cm
    waist?: number;      // 腰围 cm
    hip?: number;        // 臀围 cm
    shoulder?: number;   // 肩宽 cm
    sleeve?: number;     // 袖长 cm
    neck?: number;       // 颈围 cm
    bicep?: number;      // 上臂围 cm
    wrist?: number;      // 腕围 cm
    thigh?: number;      // 大腿围 cm
    knee?: number;       // 膝围 cm
    ankle?: number;      // 踝围 cm
    outseam?: number;    // 裤长 cm
    inseam?: number;     // 内裤长 cm
  };
  
  // 服装类型
  garmentType: 'top' | 'bottom' | 'dress' | 'jacket' | 'shirt' | 'pants' | 'skirt';
  
  // 版型偏好
  fit?: 'slim' | 'regular' | 'relaxed' | 'oversized';
  
  // 面料特性（影响松量）
  fabric?: {
    stretch?: 'none' | 'low' | 'medium' | 'high';  // 弹力
    weight?: 'light' | 'medium' | 'heavy';         // 厚薄
    drape?: 'crisp' | 'moderate' | 'fluid';        // 垂感
  };
  
  // 设计细节
  details?: {
    collar?: boolean;      // 领子
    cuff?: boolean;        // 袖口
    pleats?: boolean;      // 褶皱
    darts?: boolean;       // 省道
    lining?: boolean;      // 里布
  };
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

// 计算基础松量
function calculateBaseEase(params: PatternCalculateRequest): Record<string, number> {
  const fitEase = {
    slim: { chest: 4, waist: 2, hip: 3, sleeve: 1 },
    regular: { chest: 8, waist: 4, hip: 5, sleeve: 2 },
    relaxed: { chest: 12, waist: 6, hip: 8, sleeve: 3 },
    oversized: { chest: 20, waist: 10, hip: 15, sleeve: 5 },
  };
  
  const base = fitEase[params.fit || 'regular'];
  const fabric = params.fabric;
  
  // 面料修正
  let stretchFactor = 1;
  if (fabric?.stretch === 'high') stretchFactor = 0.7;
  else if (fabric?.stretch === 'medium') stretchFactor = 0.85;
  else if (fabric?.stretch === 'low') stretchFactor = 1.0;
  else stretchFactor = 1.15; // 无弹力需更多松量
  
  let weightFactor = 1;
  if (fabric?.weight === 'heavy') weightFactor = 1.2;
  else if (fabric?.weight === 'light') weightFactor = 0.9;
  
  return {
    chest: Math.round(base.chest * stretchFactor * weightFactor),
    waist: Math.round(base.waist * stretchFactor * weightFactor),
    hip: Math.round(base.hip * stretchFactor * weightFactor),
    sleeve: Math.round(base.sleeve * stretchFactor * weightFactor),
  };
}

// 构建 LLM 提示词
function buildPatternPrompt(params: PatternCalculateRequest): string {
  const m = params.measurements;
  const ease = calculateBaseEase(params);
  
  return `你是资深打板师，拥有 30 年高级定制经验。请根据以下身材数据计算 ${params.garmentType} 的关键版型尺寸（含松量），返回标准 JSON 格式。

【身材实测数据】
身高: ${m.height}cm
体重: ${m.weight}kg
${m.chest ? `胸围: ${m.chest}cm` : ''}
${m.waist ? `腰围: ${m.waist}cm` : ''}
${m.hip ? `臀围: ${m.hip}cm` : ''}
${m.shoulder ? `肩宽: ${m.shoulder}cm` : ''}
${m.sleeve ? `袖长: ${m.sleeve}cm` : ''}
${m.neck ? `颈围: ${m.neck}cm` : ''}
${m.bicep ? `上臂围: ${m.bicep}cm` : ''}
${m.wrist ? `腕围: ${m.wrist}cm` : ''}
${m.thigh ? `大腿围: ${m.thigh}cm` : ''}
${m.knee ? `膝围: ${m.knee}cm` : ''}
${m.ankle ? `踝围: ${m.ankle}cm` : ''}
${m.outseam ? `裤长: ${m.outseam}cm` : ''}
${m.inseam ? `内裤长: ${m.inseam}cm` : ''}

【版型参数】
服装类型: ${params.garmentType}
版型偏好: ${params.fit || 'regular'}
面料弹力: ${params.fabric?.stretch || 'none'}
面料厚薄: ${params.fabric?.weight || 'medium'}
面料垂感: ${params.fabric?.drape || 'moderate'}

【基础松量参考（已按面料修正）】
胸围松量: ${ease.chest}cm
腰围松量: ${ease.waist}cm
臀围松量: ${ease.hip}cm
袖长松量: ${ease.sleeve}cm

【设计细节】
${params.details?.collar ? '含领子' : '无领子'}
${params.details?.cuff ? '含袖口' : '无袖口'}
${params.details?.pleats ? '含褶皱' : '无褶皱'}
${params.details?.darts ? '含省道' : '无省道'}
${params.details?.lining ? '含里布' : '无里布'}

请返回 JSON，包含以下字段（所有尺寸单位 cm，保留 1 位小数）：
{
  "pattern": {
    // 上装通用
    "neck_width": 0,
    "neck_depth": 0,
    "shoulder_width": 0,
    "chest_width": 0,
    "waist_width": 0,
    "hip_width": 0,
    "armhole_depth": 0,
    "sleeve_length": 0,
    "sleeve_cap_height": 0,
    "bicep_width": 0,
    "wrist_width": 0,
    "center_back_length": 0,
    "center_front_length": 0,
    "across_back": 0,
    "across_front": 0,
    
    // 下装通用
    "waistband_width": 0,
    "rise": 0,
    "thigh_width": 0,
    "knee_width": 0,
    "hem_width": 0,
    "outseam": 0,
    "inseam": 0,
    
    // 连衣裙
    "total_length": 0,
    
    // 松量明细
    "ease": {"chest": ${ease.chest}, "waist": ${ease.waist}, "hip": ${ease.hip}, "sleeve": ${ease.sleeve}}
  },
  "cutting_notes": ["关键裁剪提示..."],
  "sewing_sequence": ["缝制顺序 1", "缝制顺序 2"],
  "fabric_consumption_m": 0
}

只返回 JSON，不要额外解释。`;
}

// 计算版型尺寸
export async function onRequestPost(context: { request: Request; env: Env }) {
  try {
    const body = await context.request.json() as PatternCalculateRequest;
    
    // 验证必填
    if (!body.measurements?.height || !body.measurements?.weight) {
      return errorResponse('身高和体重为必填项');
    }
    if (!body.garmentType) {
      return errorResponse('garmentType 为必填项');
    }
    
    const env = context.env;
    
    // 调用 LLM 计算版型
    const prompt = buildPatternPrompt(body);
    
    let aiResponse;
    try {
      aiResponse = await env.AI.run(
        '@cf/meta/muse-ember-1.1',
        {
          messages: [
            { role: 'system', content: '你是资深打板师，精通各类服装版型计算。只返回有效 JSON，不添加任何额外文本。' },
            { role: 'user', content: prompt }
          ],
          temperature: 0.1,
          max_tokens: 2048,
        }
      );
    } catch (aiError) {
      console.error('Workers AI error:', aiError);
      // 回退到基础算法计算
      const fallbackData = generateFallbackPattern(body);
      return jsonResponse({
        success: true,
        data: fallbackData,
        fallback: true,
        error: 'AI unavailable, using fallback algorithm'
      });
    }
    
    let patternData;
    try {
      // LLM 返回可能包含 markdown 代码块，需要清理
      let responseText = aiResponse.response || JSON.stringify(aiResponse);
      responseText = responseText.replace(/```json\n?|\n?```/g, '').trim();
      patternData = JSON.parse(responseText);
    } catch (parseError) {
      console.error('LLM response parse error:', parseError, aiResponse);
      // 回退到基础算法计算
      patternData = generateFallbackPattern(body);
    }
    
    // 保存到数据库（如果有 orderId）
    // TODO: 如果前端传入 orderId，可关联保存
    
    return jsonResponse({
      success: true,
      data: patternData
    });
  } catch (e) {
    console.error('Pattern calculation error:', e);
    return errorResponse('版型计算失败，请重试', 500);
  }
}

// 回退算法（不依赖 LLM 的基础计算）
function generateFallbackPattern(params: PatternCalculateRequest) {
  const m = params.measurements;
  const ease = calculateBaseEase(params);
  const fit = params.fit || 'regular';
  
  // 基础比例系数
  const coeff = {
    neckWidth: 0.37,
    neckDepth: 0.18,
    shoulderWidth: 1.0,
    chestWidth: 0.5,
    waistWidth: 0.5,
    hipWidth: 0.5,
    armholeDepth: 0.23,
    sleeveLength: 1.0,
    sleeveCapHeight: 0.15,
    bicepWidth: 0.45,
    wristWidth: 0.2,
    centerBackLength: 0.45,
    centerFrontLength: 0.48,
    acrossBack: 0.25,
    acrossFront: 0.22,
    waistbandWidth: 0.5,
    rise: 0.25,
    thighWidth: 0.55,
    kneeWidth: 0.35,
    hemWidth: 0.4,
    outseam: 1.0,
    inseam: 0.8,
    totalLength: 0.65,
  };
  
  const pattern: Record<string, number> = {};
  
  // 根据服装类型计算
  if (['top', 'shirt', 'jacket', 'dress'].includes(params.garmentType)) {
    pattern.neck_width = Number((m.neck || m.chest! * 0.37) * coeff.neckWidth + 1);
    pattern.neck_depth = Number(m.neck * coeff.neckDepth);
    pattern.shoulder_width = Number((m.shoulder || m.chest! * 0.25) + ease.sleeve);
    pattern.chest_width = Number((m.chest || m.height * 0.52) / 2 + ease.chest / 2);
    pattern.waist_width = Number((m.waist || m.chest! * 0.85) / 2 + ease.waist / 2);
    pattern.armhole_depth = Number((m.chest || 90) * coeff.armholeDepth);
    pattern.sleeve_length = Number((m.sleeve || m.height * 0.34) + ease.sleeve);
    pattern.sleeve_cap_height = Number(pattern.armhole_depth * coeff.sleeveCapHeight);
    pattern.bicep_width = Number((m.bicep || 32) / 2 + ease.chest * 0.3);
    pattern.wrist_width = Number((m.wrist || 16) / 2 + 1);
    pattern.center_back_length = Number(m.height * coeff.centerBackLength);
    pattern.center_front_length = Number(m.height * coeff.centerFrontLength);
    pattern.across_back = Number(pattern.chest_width * coeff.acrossBack);
    pattern.across_front = Number(pattern.chest_width * coeff.acrossFront);
  }
  
  if (['bottom', 'pants', 'skirt', 'dress'].includes(params.garmentType)) {
    pattern.waistband_width = Number((m.waist || m.chest! * 0.85) / 2 + ease.waist / 2);
    pattern.rise = Number((m.outseam || m.height * 0.45) * coeff.rise);
    pattern.thigh_width = Number((m.thigh || m.hip! * 0.6) / 2 + ease.hip / 2);
    pattern.knee_width = Number((m.knee || 38) / 2 + 2);
    pattern.hem_width = Number(pattern.thigh_width * coeff.hemWidth);
    pattern.outseam = Number(m.outseam || m.height * coeff.outseam);
    pattern.inseam = Number(m.inseam || m.height * coeff.inseam);
  }
  
  if (params.garmentType === 'dress') {
    pattern.total_length = Number(m.height * coeff.totalLength);
    pattern.hip_width = Number((m.hip || m.chest! * 1.05) / 2 + ease.hip / 2);
  }
  
  // 裁剪提示
  const cuttingNotes = [
    `版型: ${fit}，基础松量 胸${ease.chest}cm/腰${ease.waist}cm/臀${ease.hip}cm`,
    `面料: ${params.fabric?.stretch || '无弹力'} ${params.fabric?.weight || '中厚'} ${params.fabric?.drape || '中垂感'}`,
    params.details?.collar ? '含领子开发' : '无领子',
    params.details?.cuff ? '含袖口开发' : '无袖口',
    params.details?.darts ? '需安排胸省/腰省' : '无省道',
  ].filter(Boolean);
  
  // 缝制顺序
  const sewingSequence = [
    '1. 肩缝合',
    '2. 袖笼安装',
    '3. 侧缝合',
    '4. 下摆/袖口处理',
    '5. 领口/袖口细节',
  ];
  
  // 估算用布
  const fabricConsumption = Math.max(
    (pattern.center_back_length || 60) / 100 + 0.3,
    (pattern.outseam || 100) / 100 + 0.2
  );
  
  return {
    pattern: {
      ...pattern,
      ease: { chest: ease.chest, waist: ease.waist, hip: ease.hip, sleeve: ease.sleeve }
    },
    cutting_notes: cuttingNotes,
    sewing_sequence: sewingSequence,
    fabric_consumption_m: Number(fabricConsumption.toFixed(1)),
  };
}

export async function onRequestOptions() {
  return new Response(null, { headers: corsHeaders() });
}