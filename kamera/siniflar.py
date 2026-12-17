def sinif_sec(istenen: str, adlar: dict[int, str]) -> list[int]:
    isimler = [i.strip() for i in istenen.split(",") if i.strip()]
    esleme = {ad: kimlik for kimlik, ad in adlar.items()}
    yok = [ad for ad in isimler if ad not in esleme]
    if yok:
        raise ValueError("modelde bulunmayan sinif: " + ", ".join(yok) +
                         " (model siniflari: " + ", ".join(esleme) + ")")
    if not isimler:
        raise ValueError("en az bir sinif adi gerekli")
    return [esleme[ad] for ad in isimler]
