"""Adapter interface for future Ajjas IoT integration (Lite 4G, Pro Max, GO).

No proprietary Ajjas endpoints or credentials are invented here. When official Ajjas API
documentation is available, implement `AjjasAdapter.normalize()` (vendor payload -> the
normalized schema accepted by POST /api/v1/telemetry/ingest) and, if Ajjas offers a pull API,
`fetch_since()`. Fields a device cannot measure must be returned as None (never estimated).
"""
from abc import ABC, abstractmethod


class TelemetryAdapter(ABC):
    @abstractmethod
    def normalize(self, vendor_payload: dict) -> dict:
        """Return dict with device_id, timestamp(ISO8601), latitude, longitude and optional
        speed_kmh, heading, gps_accuracy_m, ignition_12v_status, aux_voltage, motor_running,
        implement_engaged, ev_soc_percent, charging_status, gsm_signal, tamper_alert, power_connected."""


class AjjasAdapter(TelemetryAdapter):
    vendor = "ajjas"
    status = "pending_official_api_documentation"

    def normalize(self, vendor_payload: dict) -> dict:
        raise NotImplementedError("Awaiting official Ajjas API documentation")


class GenericAdapter(TelemetryAdapter):
    """Pass-through for trackers that already post the normalized schema."""

    def normalize(self, vendor_payload: dict) -> dict:
        return vendor_payload
