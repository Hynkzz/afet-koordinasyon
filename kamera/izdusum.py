"""Kamera izdusumu: piksel konumundan yere carpan ışının enlem/boylama donusumu."""
import math

DUNYA_YARICAP_M = 6_371_000


def yer_noktasi(poz: dict, u: float, v: float) -> tuple[float, float] | None:
    """Piksel (u,v) icin yer kesisimini (lat, lon) olarak dondurur.

    Args:
        poz: {"lat", "lon", "yukseklik_m", "yon_derece", "egim_derece", "fov_derece",
              "genislik", "yukseklik"}
        u: yatay oran 0-1 (sol=0)
        v: dikey oran 0-1 (ust=0)

    Returns:
        (lat, lon) derece cinsinden veya None (ufuk uzeri/asagi bakmiyorsa).
    """
    lat = poz["lat"]
    lon = poz["lon"]
    yukseklik = poz["yukseklik_m"]
    yon = math.radians(poz["yon_derece"])      # 0=kuzey, saat yonunde
    egim = math.radians(poz["egim_derece"])    # negatif=asagi, -90=dik asagi
    fov = math.radians(poz["fov_derece"])
    genislik = poz["genislik"]
    yukseklik_px = poz["yukseklik"]

    # Odak uzakligi (piksel): dikey FOV'dan
    f = (yukseklik_px / 2) / math.tan(fov / 2)

    # Kameraya gore normalized koordinatlar (merkez=0, sag/asagi pozitif)
    x_cam = (u - 0.5) * genislik
    y_cam = (v - 0.5) * yukseklik_px

    # Isin yonu kamera koordinatlari (x sag, y asagi, z ileri)
    # Normalize etmeye gerek yok, kesisim icin yon yeterli.
    rx_cam = x_cam / f
    ry_cam = y_cam / f
    rz_cam = 1.0

    # Dunya koordinatlari (x=dogu, y=kuzey, z=yukari)
    # Ilk egim (x ekseni etrafinda), sonra yon (z ekseni etrafinda)
    # Egim: negatif = asagi bakis. Kameranin ileri vektoru:
    #   forward = (sin(yon)*cos(egim), cos(yon)*cos(egim), -sin(egim))
    # Sag vektor (yukari bileşeni 0):
    #   right = (cos(yon), -sin(yon), 0)
    # Asagi vektor = cross(forward, right):
    #   down = (-sin(egim)*sin(yon), -sin(egim)*cos(yon), -cos(egim))

    sin_y, cos_y = math.sin(yon), math.cos(yon)
    sin_p, cos_p = math.sin(egim), math.cos(egim)

    # Dunya koordinatlarinda isin yonu
    # right = (cos_y, -sin_y, 0)
    # down  = (-sin_p*sin_y, -sin_p*cos_y, -cos_p)
    # fwd   = (cos_p*sin_y, cos_p*cos_y, sin_p)   # egim negatif=asagi -> fwd_z=sin(egim) negatif
    rx = rx_cam * cos_y + ry_cam * (-sin_p * sin_y) + rz_cam * (cos_p * sin_y)
    ry = rx_cam * (-sin_y) + ry_cam * (-sin_p * cos_y) + rz_cam * (cos_p * cos_y)
    rz = rx_cam * 0 + ry_cam * (-cos_p) + rz_cam * sin_p

    # Yere carpma: kamera (0,0,yukseklik), yon (rx,ry,rz), z=0 düzlemi
    # yukseklik + t * rz = 0  =>  t = -yukseklik / rz
    if rz >= 0:  # ufukta veya ufuk uzeri (asagi bakmiyor)
        return None

    t = -yukseklik / rz
    x = t * rx  # dogu yonu metre
    y = t * ry  # kuzey yonu metre

    # Equirectangular ters donusum (direk.geometri.yerel ile ayni)
    lat_son = lat + math.degrees(y / DUNYA_YARICAP_M)
    lon_son = lon + math.degrees(x / (DUNYA_YARICAP_M * math.cos(math.radians(lat))))
    return lat_son, lon_son
