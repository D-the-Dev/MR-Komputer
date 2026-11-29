from sqlalchemy import Column, Integer, String, Float, Boolean, Text, Index
from database import Base


class CPU(Base):
    __tablename__ = "cpus"
    __table_args__ = (
        Index("ix_cpus_socket_price", "socket", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    core_count = Column(Integer, nullable=True)
    core_clock = Column(Float, nullable=True)
    boost_clock = Column(Float, nullable=True)
    microarchitecture = Column(String(100), nullable=True)
    tdp = Column(Integer, nullable=True)
    graphics = Column(String(100), nullable=True)
    socket = Column(String(50), nullable=True, index=True)


class Motherboard(Base):
    __tablename__ = "motherboards"
    __table_args__ = (
        Index("ix_mobos_sock_ddr_price", "socket", "ddr_type", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    socket = Column(String(50), nullable=True, index=True)
    form_factor = Column(String(50), nullable=True, index=True)
    max_memory = Column(Integer, nullable=True)
    memory_slots = Column(Integer, nullable=True)
    color = Column(String(100), nullable=True)
    has_wifi = Column(Boolean, default=False, nullable=False)
    ddr_type = Column(String(20), nullable=True, index=True)


class VideoCard(Base):
    __tablename__ = "video_cards"
    __table_args__ = (
        Index("ix_gpus_tdp_len_price", "tdp", "length", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    chipset = Column(String(100), nullable=True, index=True)
    memory = Column(Integer, nullable=True)  # VRAM in GB
    core_clock = Column(Integer, nullable=True)
    boost_clock = Column(Integer, nullable=True)
    color = Column(String(100), nullable=True)
    length = Column(Float, nullable=True)  # in mm
    tdp = Column(Integer, nullable=True, index=True)  # in Watts


class Memory(Base):
    __tablename__ = "memories"
    __table_args__ = (
        Index("ix_mems_ddr_gb_price", "speed_type", "total_gb", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    speed_type = Column(String(20), nullable=True, index=True)  # e.g., DDR4, DDR5
    speed_mhz = Column(Integer, nullable=True)  # e.g., 3200, 6000
    modules_count = Column(Integer, nullable=True)  # e.g., 2
    module_size_gb = Column(Integer, nullable=True)  # e.g., 16
    total_gb = Column(Integer, nullable=True, index=True)  # e.g., 32
    price_per_gb = Column(Float, nullable=True)
    color = Column(String(100), nullable=True)
    first_word_latency = Column(Float, nullable=True)
    cas_latency = Column(Integer, nullable=True)


class PowerSupply(Base):
    __tablename__ = "power_supplies"
    __table_args__ = (
        Index("ix_psus_watt_price", "wattage", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    type = Column(String(50), nullable=True)
    efficiency = Column(String(50), nullable=True)  # e.g., Gold, Bronze
    wattage = Column(Integer, nullable=True, index=True)
    modular = Column(String(50), nullable=True)
    color = Column(String(100), nullable=True)


class Case(Base):
    __tablename__ = "cases"
    __table_args__ = (
        Index("ix_cases_gpu_price", "max_gpu_length", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    type = Column(String(100), nullable=True, index=True)  # e.g., ATX Mid Tower
    color = Column(String(100), nullable=True)
    psu = Column(String(100), nullable=True)
    side_panel = Column(String(100), nullable=True)
    external_volume = Column(Float, nullable=True)
    internal_35_bays = Column(Integer, nullable=True)
    max_gpu_length = Column(Float, nullable=True)  # in mm


class CPUCooler(Base):
    __tablename__ = "cpu_coolers"
    __table_args__ = (
        Index("ix_coolers_type_tdp_price", "cooler_type", "tdp_rating", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    rpm = Column(String(50), nullable=True)
    noise_level = Column(String(50), nullable=True)
    color = Column(String(100), nullable=True)
    size = Column(Integer, nullable=True)  # Radiator size (e.g. 240, 360)
    cooler_type = Column(String(20), nullable=True, index=True)  # air or liquid
    tdp_rating = Column(Integer, nullable=True)  # cooling capacity in Watts


class Storage(Base):
    __tablename__ = "storages"
    __table_args__ = (
        Index("ix_storages_type_cap_price", "type", "capacity", "price"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    capacity = Column(Integer, nullable=True)  # in GB (e.g. 1000, 2000)
    price_per_gb = Column(Float, nullable=True)
    type = Column(String(50), nullable=True, index=True)  # SSD or HDD
    cache = Column(Integer, nullable=True)
    form_factor = Column(String(50), nullable=True)
    interface = Column(String(50), nullable=True)


class WirelessCard(Base):
    __tablename__ = "wireless_cards"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    protocol = Column(String(50), nullable=True)
    interface = Column(String(50), nullable=True)
    color = Column(String(100), nullable=True)


class CaseFan(Base):
    __tablename__ = "case_fans"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    price = Column(Float, nullable=True, index=True)
    size = Column(Integer, nullable=True)  # in mm (e.g., 120, 140)
    color = Column(String(100), nullable=True)
    rpm = Column(String(50), nullable=True)
    airflow = Column(String(50), nullable=True)
    noise_level = Column(String(50), nullable=True)
    pwm = Column(Boolean, nullable=True)


class Admin(Base):
    __tablename__ = "admins"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(100), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)


class QuickTemplate(Base):
    __tablename__ = "quick_templates"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    purpose = Column(String(50), nullable=False, index=True)  # gaming, editing, office
    power_tier = Column(String(100), nullable=False, index=True)  # Rumah 1300W+, Rumah 900W, etc.
    components_json = Column(Text, nullable=False)
    total_price = Column(Float, nullable=True)
    total_tdp = Column(Integer, nullable=True)
    description = Column(Text, nullable=True)


class ComponentRequest(Base):
    __tablename__ = "component_requests"

    id = Column(Integer, primary_key=True, index=True)
    category = Column(String(50), nullable=False, index=True)
    component_name = Column(String(255), nullable=False, index=True)
    brand = Column(String(100), nullable=True)
    estimated_price_idr = Column(Float, nullable=True)
    notes = Column(Text, nullable=True)
    status = Column(String(30), default="pending", nullable=False, index=True)  # pending, added, rejected
    created_at = Column(String(60), nullable=True)


class SystemSetting(Base):
    __tablename__ = "system_settings"

    key = Column(String(100), primary_key=True, index=True)
    value = Column(String(255), nullable=False)
    updated_at = Column(String(60), nullable=True)
