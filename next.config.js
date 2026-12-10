/** @type {import('next').NextConfig} */

/**
 * 允许的 CORS 来源：从环境变量读取，逗号分隔；未配置时仅允许本机
 * 禁止使用通配符配合 Allow-Credentials（违反 CORS 规范且放宽攻击面）
 */
const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:10001')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

/**
 * 允许的图片远程域名：从环境变量读取，逗号分隔；默认仅本机 MinIO
 */
const imageHosts = (process.env.IMAGE_REMOTE_HOSTS || 'localhost')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

/** 默认构建输出目录；可用 NEXT_DIST_DIR 隔离损坏缓存 */
const DEFAULT_DIST_DIR = '.next';
/** 实际构建输出目录 */
const configuredDistDir = (process.env.NEXT_DIST_DIR || '').trim();
const distDir = configuredDistDir || DEFAULT_DIST_DIR;

const nextConfig = {
  distDir,
  experimental: {
    serverComponentsExternalPackages: ['@prisma/client', 'bcryptjs', 'pdfjs-dist'],
  },
  images: {
    remotePatterns: [
      ...imageHosts.map((hostname) => ({
        protocol: 'http',
        hostname,
        port: hostname === 'localhost' ? '9000' : undefined,
      })),
      ...imageHosts.map((hostname) => ({
        protocol: 'https',
        hostname,
      })),
    ],
  },
  async headers() {
    return [
      {
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Credentials', value: 'true' },
          { key: 'Access-Control-Allow-Origin', value: corsOrigins.join(', ') },
          { key: 'Access-Control-Allow-Methods', value: 'GET,DELETE,PATCH,POST,PUT,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
