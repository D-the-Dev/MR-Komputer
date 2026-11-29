import json
import math
from typing import Optional, List, Dict, Any, Union
from pydantic import BaseModel, Field, ConfigDict, field_validator


def _ensure_finite_float(v: Optional[float], field_name: str = "Nilai") -> Optional[float]:
    if v is None:
        return None
    if math.isnan(v) or math.isinf(v):
        raise ValueError(f"{field_name} tidak valid (NaN/Infinity ditolak).")
    return v


class PaginatedResponse(BaseModel):
    items: List[Any]
    total: int
    page: int
    page_size: int
    total_pages: int


# ==========================================
# Recommendation Schemas
# ==========================================

class RecommendationRequest(BaseModel):
    home_power_watt: int = Field(
        ..., ge=450, le=20000,
        description="Kapasitas daya listrik rumah dalam Watt (contoh: 450, 900, 1300, 2200)"
    )
    has_heavy_appliances: bool = Field(False, description="Apakah rumah menggunakan peralatan listrik berat seperti AC, Kulkas Besar, Water Heater")
    purpose: str = Field(..., min_length=2, max_length=30, description="Tujuan penggunaan PC: 'gaming', 'editing', atau 'office'")
    storage_needs: str = Field("both", min_length=2, max_length=20, description="Kebutuhan penyimpanan: 'large' (kapasitas besar), 'fast' (kecepatan tinggi), atau 'both'")
    needs_wifi: bool = Field(False, description="Apakah membutuhkan konektivitas Wi-Fi nirkabel")
    preferred_brand: Optional[str] = Field(None, max_length=30, description="Preferensi brand CPU: 'amd', 'intel', atau null")
    preferred_gpu_brand: Optional[str] = Field(None, max_length=30, description="Preferensi brand GPU: 'nvidia', 'amd', atau null")
    locked_components: Optional[Dict[str, Union[int, str]]] = Field(None, description="Komponen yang dikunci oleh pengguna (misal: {'cpu': 5, 'gpu': 12})")
    owned_component_keys: Optional[List[str]] = Field(None, description="Daftar kategori komponen terkunci yang sudah dimiliki pengguna di rumah (Rp 0 / tidak memotong anggaran)")
    max_budget: float = Field(..., ge=100.0, le=25000.0, description="Anggaran maksimum dalam USD")

    @field_validator("max_budget")
    @classmethod
    def validate_budget_finite(cls, v: float) -> float:
        return float(_ensure_finite_float(v, "Anggaran"))

    @field_validator("purpose")
    @classmethod
    def validate_purpose(cls, v: str) -> str:
        norm = str(v or "").strip().lower()
        if norm not in {"gaming", "editing", "office"}:
            raise ValueError("Tujuan penggunaan tidak valid (wajib gaming, editing, atau office).")
        return norm

    @field_validator("storage_needs")
    @classmethod
    def validate_storage_needs(cls, v: str) -> str:
        norm = str(v or "both").strip().lower()
        if norm not in {"fast", "large", "both"}:
            raise ValueError("Kebutuhan storage tidak valid (wajib fast, large, atau both).")
        return norm

    @field_validator("locked_components")
    @classmethod
    def validate_locked_components(cls, v: Optional[Dict[str, Union[int, str]]]) -> Optional[Dict[str, Union[int, str]]]:
        if v is None:
            return None
        if len(v) > 10:
            raise ValueError("Jumlah komponen terkunci maksimal 10 kategori.")
        for k, val in v.items():
            if len(str(k)) > 32 or (isinstance(val, str) and len(val) > 140):
                raise ValueError("Format identifikasi komponen terkunci melebihi batas karakter aman.")
        return v

    @field_validator("owned_component_keys")
    @classmethod
    def validate_owned_keys(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        if len(v) > 10:
            raise ValueError("Jumlah komponen berstatus sudah dimiliki maksimal 10 entri.")
        return [str(item)[:32] for item in v]


class RecommendedComponent(BaseModel):
    component_type: str
    id: Optional[int] = None
    name: str
    price: float
    specs: Dict[str, Any]
    explanation: str


class PowerAnalysis(BaseModel):
    home_power_watt: int
    has_heavy_appliances: bool
    deduction_percentage: int
    power_ceiling_watt: int
    total_system_tdp: int
    recommended_psu_wattage: int
    selected_psu_wattage: int
    is_safe: bool
    power_warning: Optional[str] = None


class RecommendationResponse(BaseModel):
    components: List[RecommendedComponent]
    total_price: float
    total_tdp: int
    power_analysis: PowerAnalysis
    compatibility_status: str
    diagnosis_messages: List[str]
    summary: str


# ==========================================
# Diagnosis Schemas
# ==========================================

class DiagnosisRequest(BaseModel):
    cpu_id: Optional[int] = None
    motherboard_id: Optional[int] = None
    ram_id: Optional[int] = None
    gpu_id: Optional[int] = None
    psu_id: Optional[int] = None
    case_id: Optional[int] = None
    cooler_id: Optional[int] = None
    storage_id: Optional[int] = None
    home_power_watt: Optional[int] = None
    has_heavy_appliances: Optional[bool] = False


class DiagnosisIssue(BaseModel):
    type: str  # "error", "warning", "info"
    component_a: str
    component_b: Optional[str] = None
    message: str


class DiagnosisResponse(BaseModel):
    is_compatible: bool
    total_price: float
    total_tdp: int
    power_analysis: Optional[PowerAnalysis] = None
    issues: List[DiagnosisIssue]
    components: Dict[str, Optional[Any]]


# ==========================================
# Template Schemas
# ==========================================

class QuickTemplateCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    purpose: str = Field(..., min_length=2, max_length=30)
    power_tier: str = Field(..., min_length=1, max_length=30)
    components_json: str = Field(..., max_length=32768)
    total_price: Optional[float] = Field(None, ge=0.0, le=100000.0)
    total_tdp: Optional[int] = Field(None, ge=0, le=5000)
    description: Optional[str] = Field(None, max_length=1000)

    @field_validator("components_json")
    @classmethod
    def validate_components_json(cls, v: str) -> str:
        try:
            parsed = json.loads(v)
        except Exception:
            raise ValueError("components_json harus berupa string JSON yang valid.")
        if not isinstance(parsed, list):
            raise ValueError("components_json wajib berbentuk array JSON komponen.")
        return v

    @field_validator("total_price")
    @classmethod
    def validate_total_price_finite(cls, v: Optional[float]) -> Optional[float]:
        return _ensure_finite_float(v, "total_price")


class QuickTemplateResponse(BaseModel):
    id: int
    name: str
    purpose: str
    power_tier: str
    components_json: str
    components_detail: Optional[List[Dict[str, Any]]] = None
    total_price: Optional[float] = None
    total_tdp: Optional[int] = None
    description: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Admin & Auth Schemas
# ==========================================

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class AdminResponse(BaseModel):
    id: int
    username: str
    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Component Request (Feedback User) & Settings Schemas
# ==========================================

class ComponentRequestCreate(BaseModel):
    category: str = Field(..., min_length=2, max_length=30)
    component_name: str = Field(..., min_length=2, max_length=120)
    brand: Optional[str] = Field(None, max_length=60)
    estimated_price_idr: Optional[float] = Field(None, ge=0.0, le=500_000_000.0)
    notes: Optional[str] = Field(None, max_length=400)

    @field_validator("estimated_price_idr")
    @classmethod
    def validate_est_price_finite(cls, v: Optional[float]) -> Optional[float]:
        return _ensure_finite_float(v, "Perkiraan harga")


class ComponentRequestStatusUpdate(BaseModel):
    status: str  # "pending", "added", "rejected"


class ComponentRequestResponse(BaseModel):
    id: int
    category: str
    component_name: str
    brand: Optional[str] = None
    estimated_price_idr: Optional[float] = None
    notes: Optional[str] = None
    status: str
    created_at: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class ExchangeRateUpdate(BaseModel):
    usd_to_idr: float = Field(..., ge=1000.0, le=100000.0)

    @field_validator("usd_to_idr")
    @classmethod
    def validate_rate_finite(cls, v: float) -> float:
        return float(_ensure_finite_float(v, "Nilai kurs"))


class SystemSettingsResponse(BaseModel):
    usd_to_idr: float
    updated_at: Optional[str] = None
