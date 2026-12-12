-- Beuny 旗舰店初始数据库架构
-- 版本: 1
-- 创建时间: 2026-12-12

-- 用户/客户表
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,                    -- UUID
    name TEXT NOT NULL,                     -- 姓名
    phone TEXT NOT NULL UNIQUE,             -- 手机号
    email TEXT,                             -- 邮箱（可选）
    address TEXT NOT NULL,                  -- 收货地址
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 版型档案表（每个用户的身材数据永久保存）
CREATE TABLE IF NOT EXISTS body_profiles (
    id TEXT PRIMARY KEY,                    -- UUID
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    garment_type TEXT NOT NULL,             -- 'top' | 'bottom' | 'dress'
    
    -- 通用测量
    height REAL NOT NULL,                   -- 身高
    weight REAL NOT NULL,                   -- 体重
    
    -- 上装测量
    chest REAL,                             -- 胸围
    waist REAL,                             -- 腰围
    shoulder REAL,                          -- 肩宽
    sleeve REAL,                            -- 袖长
    back_length REAL,                       -- 后背长
    armhole REAL,                           -- 袖围/臂围
    
    -- 下装测量
    hip REAL,                               -- 臀围
    thigh REAL,                             -- 大腿围
    outseam REAL,                           -- 裤长/侧长
    inseam REAL,                            -- 内裤长
    
    -- 连衣裙/套装测量
    dress_length REAL,                      -- 裙长/总长
    
    notes TEXT,                             -- 备注/特殊需求
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    UNIQUE(user_id, garment_type)           -- 每用户每类型一条档案
);

-- 定制订单表
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,                    -- UUID
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body_profile_id TEXT NOT NULL REFERENCES body_profiles(id),
    
    -- 风格偏好
    series TEXT NOT NULL,                   -- 'light' | 'comfort' | 'luxury'
    colors TEXT NOT NULL,                   -- JSON 数组: ['neutral', 'warm']
    occasions TEXT NOT NULL,                -- JSON 数组: ['daily', 'travel']
    special_requests TEXT,                  -- 特殊需求备注
    
    -- 价格与工期
    estimated_price_min INTEGER,            -- 预估最低价（分）
    estimated_price_max INTEGER,            -- 预估最高价（分）
    estimated_timeline_days INTEGER,        -- 预估工期（天）
    
    -- 状态流转
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'designing' | 'confirmed' | 'producing' | 'shipped' | 'completed' | 'cancelled'
    designer_notes TEXT,                    -- 设计师备注
    confirmed_design_url TEXT,              -- 确认设计稿链接 (R2)
    pattern_files_url TEXT,                 -- 打板文件打包链接 (R2)
    
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    confirmed_at DATETIME,
    shipped_at DATETIME,
    completed_at DATETIME
);

-- 订单状态变更日志
CREATE TABLE IF NOT EXISTS order_status_logs (
    id TEXT PRIMARY KEY,                    -- UUID
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 设计方案/草图表
CREATE TABLE IF NOT EXISTS design_drafts (
    id TEXT PRIMARY KEY,                    -- UUID
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 1,     -- 版本号
    image_url TEXT NOT NULL,                -- R2 图片链接
    prompt TEXT,                            -- AI 生成提示词
    is_confirmed BOOLEAN DEFAULT FALSE,     -- 是否被客户确认
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 面料/材料库存表
CREATE TABLE IF NOT EXISTS fabrics (
    id TEXT PRIMARY KEY,                    -- UUID
    name TEXT NOT NULL,                     -- 面料名称
    category TEXT NOT NULL,                 -- 'cotton' | 'silk' | 'linen' | 'wool' | 'blend' | 'other'
    series TEXT NOT NULL,                   -- 'light' | 'comfort' | 'luxury'
    color TEXT NOT NULL,                    -- 颜色
    pattern TEXT,                           -- 图案/纹理
    composition TEXT,                       -- 成分描述
    weight_gsm INTEGER,                     -- 克重
    price_per_meter INTEGER,                -- 单价（分/米）
    stock_meters REAL DEFAULT 0,            -- 库存米数
    image_url TEXT,                         -- R2 图片链接
    is_active BOOLEAN DEFAULT TRUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 索引优化
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
CREATE INDEX IF NOT EXISTS idx_body_profiles_user ON body_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_logs_order ON order_status_logs(order_id);
CREATE INDEX IF NOT EXISTS idx_design_drafts_order ON design_drafts(order_id);
CREATE INDEX IF NOT EXISTS idx_fabrics_series ON fabrics(series, is_active);