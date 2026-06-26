import mammoth from "mammoth";
import * as XLSX from "xlsx";

const FIELD_ALIASES = {
  name: ["name", "ten san pham", "tên sản phẩm", "san pham", "sản phẩm", "product", "product name", "t n s n ph m"],
  sku: ["sku", "ma san pham", "mã sản phẩm", "ma hang", "mã hàng", "code", "m s n ph m"],
  category: ["category", "nhom", "nhóm", "nhom san pham", "nhóm sản phẩm", "loai", "loại"],
  shortDescription: ["shortdescription", "mo ta", "mô tả", "description", "gioi thieu", "giới thiệu"],
  audience: ["audience", "doi tuong", "đối tượng", "khach hang", "khách hàng", "cay trong", "cây trồng"],
  activeIngredients: ["activeingredients", "thanh phan", "thành phần", "hoat chat", "hoạt chất", "ham luong", "hàm lượng"],
  approvedClaims: ["approvedclaims", "cong dung", "công dụng", "tuyen bo", "tuyên bố", "loi ich", "lợi ích"],
  forbiddenClaims: ["forbiddenclaims", "cam", "cấm", "khong duoc dung", "không được dùng", "claim cam", "claim cấm"],
  usageInstructions: ["usageinstructions", "huong dan", "hướng dẫn", "cach dung", "cách dùng", "lieu dung", "liều dùng"],
  warnings: ["warnings", "canh bao", "cảnh báo", "luu y", "lưu ý", "chu y", "chú ý"],
  hashtags: ["hashtags", "hashtag", "tag"],
};

const REQUIRED_FIELDS = ["name", "sku"];
const MOJIBAKE_PATTERN = /Ã|Â|Ä|Æ|áº|á»|ï¼|ï¿½|�/;
const WINDOWS_1252_BYTES = new Map(Object.entries({
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87,
  "ˆ": 0x88, "‰": 0x89, "Š": 0x8A, "‹": 0x8B, "Œ": 0x8C, "Ž": 0x8E,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96,
  "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9A, "›": 0x9B, "œ": 0x9C,
  "ž": 0x9E, "Ÿ": 0x9F,
}));

function mojibakeScore(value = "") {
  const text = String(value ?? "");
  return (text.match(MOJIBAKE_PATTERN) || []).length + (text.match(/�|\?/g) || []).length * 2;
}

function encodeWindows1252(value = "") {
  return Uint8Array.from([...String(value)].map((char) => {
    if (WINDOWS_1252_BYTES.has(char)) return WINDOWS_1252_BYTES.get(char);
    return char.codePointAt(0) <= 0xFF ? char.codePointAt(0) : 0x3F;
  }));
}

export function repairMojibake(value = "") {
  const text = String(value ?? "");
  if (!MOJIBAKE_PATTERN.test(text)) return text;
  try {
    let best = text;
    let current = text;
    for (let index = 0; index < 3; index += 1) {
      const repaired = Buffer.from(encodeWindows1252(current)).toString("utf8");
      if (mojibakeScore(repaired) < mojibakeScore(best)) best = repaired;
      if (!MOJIBAKE_PATTERN.test(repaired)) return repaired;
      if (repaired === current) break;
      current = repaired;
    }
    return best;
  } catch {
    return text;
  }
}

export function normalizeHeader(value = "") {
  return repairMojibake(value)
    .trim()
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findField(header) {
  const normalized = normalizeHeader(header);
  return Object.entries(FIELD_ALIASES).find(([, aliases]) =>
    aliases.some((alias) => normalizeHeader(alias) === normalized)
  )?.[0] || null;
}

function toList(value) {
  if (Array.isArray(value)) return value.map(repairMojibake).map((item) => item.trim()).filter(Boolean);
  return repairMojibake(value || "")
    .split(/\r?\n|;|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function cleanProduct(product) {
  const next = {
    name: repairMojibake(product.name || "").trim(),
    sku: repairMojibake(product.sku || "").trim(),
    category: repairMojibake(product.category || "Chưa phân loại").trim(),
    categoryId: repairMojibake(product.categoryId || product.category || "Chưa phân loại").trim(),
    status: "draft",
    shortDescription: repairMojibake(product.shortDescription || "").trim(),
    audience: toList(product.audience),
    activeIngredients: repairMojibake(product.activeIngredients || "").trim(),
    approvedClaims: toList(product.approvedClaims),
    forbiddenClaims: toList(product.forbiddenClaims),
    usageInstructions: repairMojibake(product.usageInstructions || "").trim(),
    warnings: toList(product.warnings),
    hashtags: toList(product.hashtags),
  };
  const missingFields = REQUIRED_FIELDS.filter((field) => !next[field]);
  return { ...next, missingFields };
}

export function mapRowToProduct(row = {}) {
  const product = {};
  for (const [header, value] of Object.entries(row)) {
    const field = findField(header);
    if (!field) continue;
    product[field] = value;
  }
  return cleanProduct(product);
}

export function parseExcelBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const products = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
    for (const row of rows) {
      const product = mapRowToProduct(row);
      if (product.name || product.sku || product.activeIngredients || product.approvedClaims.length) {
        products.push({ ...product, sourceSheet: sheetName });
      }
    }
  }
  return products;
}

export function parseProductText(text = "") {
  const product = {};
  const lines = repairMojibake(text)
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length && !/[:：]/.test(lines[0])) product.name = lines[0];
  for (const line of lines) {
    const match = line.match(/^([^:：]{2,60})[:：]\s*(.+)$/);
    if (!match) continue;
    const field = findField(match[1]);
    if (!field) continue;
    product[field] = product[field] ? `${product[field]}\n${match[2]}` : match[2];
  }
  return [cleanProduct(product)].filter((item) => item.name || item.sku || item.activeIngredients || item.approvedClaims.length);
}

export async function parseProductFile({ fileName = "", buffer }) {
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (["xlsx", "xls"].includes(extension)) {
    return {
      parser: "Product Intake Agent · Excel parser",
      products: parseExcelBuffer(buffer),
      warnings: [],
    };
  }
  if (extension === "docx") {
    const result = await mammoth.extractRawText({ buffer });
    return {
      parser: "Product Intake Agent · Word parser",
      products: parseProductText(result.value),
      warnings: result.messages?.map((message) => message.message).filter(Boolean) || [],
    };
  }
  if (extension === "doc") {
    return {
      parser: "Product Intake Agent · Word parser",
      products: [],
      warnings: ["Định dạng .doc cũ chưa được hỗ trợ. Vui lòng lưu lại thành .docx để agent đọc chính xác."],
    };
  }
  throw new Error("UNSUPPORTED_PRODUCT_FILE_TYPE");
}

export function summarizeParsedProducts(products = []) {
  return {
    total: products.length,
    ready: products.filter((product) => !product.missingFields?.length).length,
    needsReview: products.filter((product) => product.missingFields?.length).length,
  };
}
