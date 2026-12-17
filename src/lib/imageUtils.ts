export async function resizeLogoFileToDataUrl(file: File, maxDim = 240): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image valide (PNG, JPG ou WebP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Le fichier image dépasse la taille maximale autorisée de 5 Mo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Impossible de lire cette image.'));
      image.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Dimensions de l’image invalides.');
    }

    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Votre navigateur ne permet pas le traitement d’image.');
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Préserver la transparence en PNG, sinon fallback JPEG si trop lourd
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 130000) {
      // Fond blanc propre avant conversion JPEG
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    }

    if (dataUrl.length > 145000) {
      // Seconde passe plus compacte si l'image est très dense
      const smaller = document.createElement('canvas');
      smaller.width = Math.max(1, Math.round(targetW * 0.7));
      smaller.height = Math.max(1, Math.round(targetH * 0.7));
      const sCtx = smaller.getContext('2d');
      if (sCtx) {
        sCtx.fillStyle = '#ffffff';
        sCtx.fillRect(0, 0, smaller.width, smaller.height);
        sCtx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
        dataUrl = smaller.toDataURL('image/jpeg', 0.8);
      }
    }

    if (dataUrl.length > 148000) {
      throw new Error('Le logo reste trop volumineux après compression. Utilisez une image plus simple.');
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function resizeAvatarFileToDataUrl(file: File, targetSize = 200): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image valide (PNG, JPG ou WebP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('La photo dépasse la taille maximale autorisée de 5 Mo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Impossible de lire cette photo.'));
      image.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Dimensions de la photo invalides.');
    }

    // Recadrage carré centré (cover) pour un rendu net en avatar
    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Votre navigateur ne permet pas le traitement d’image.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > 85000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }
    if (dataUrl.length > 88000) {
      const smaller = document.createElement('canvas');
      smaller.width = 140;
      smaller.height = 140;
      const sCtx = smaller.getContext('2d');
      if (sCtx) {
        sCtx.fillStyle = '#ffffff';
        sCtx.fillRect(0, 0, 140, 140);
        sCtx.drawImage(canvas, 0, 0, 140, 140);
        dataUrl = smaller.toDataURL('image/jpeg', 0.72);
      }
    }

    if (dataUrl.length > 88000) {
      throw new Error('La photo reste trop volumineuse après compression.');
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

