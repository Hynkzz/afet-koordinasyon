"""Drone kamerasindaki pikselin yerdeki konumu: isin duz zemine carpana kadar uzatilir."""
import math

DUNYA_YARICAP_M = 6_371_000


def yer_noktasi(poz: dict, u: float, v: float) -> tuple[float, float] | None:
    """(u, v): goruntude 0-1 oranli konum, sol ust kose orijin. Isin yere carpmiyorsa None."""
    yon = math.radians(poz["yon_derece"])
    egim = math.radians(poz["egim_derece"])
    odak = (poz["yukseklik"] / 2) / math.tan(math.radians(poz["fov_derece"]) / 2)
    sag = (u - 0.5) * poz["genislik"] / odak
    asagi = (v - 0.5) * poz["yukseklik"] / odak
    sy, cy, se, ce = math.sin(yon), math.cos(yon), math.sin(egim), math.cos(egim)
    # Dunya ekseni dogu-kuzey-yukari; kamera once egim, sonra yon kadar dondurulmus.
    dogu = sag * cy - asagi * se * sy + ce * sy
    kuzey = -sag * sy - asagi * se * cy + ce * cy
    yukari = -asagi * ce + se
    if yukari >= 0:
        return None
    t = -poz["yukseklik_m"] / yukari
    lat = poz["lat"] + math.degrees(t * kuzey / DUNYA_YARICAP_M)
    lon = poz["lon"] + math.degrees(t * dogu / (DUNYA_YARICAP_M * math.cos(math.radians(poz["lat"]))))
    return lat, lon
