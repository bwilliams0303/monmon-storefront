/**
 * PUTs a file to a presigned S3 address and reports progress (fetch can't report upload progress,
 * so this uses XMLHttpRequest). Rejects with a plain-language Error.
 */
export function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    // Signed into the address: the upload is refused if it differs.
    request.setRequestHeader("Content-Type", contentType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`"${file.name}" couldn't be uploaded. Please try again.`));
      }
    };
    request.onerror = () =>
      reject(new Error(`"${file.name}" couldn't be uploaded. Check your connection and try again.`));
    request.onabort = () => reject(new Error(`"${file.name}" upload was stopped.`));
    request.send(file);
  });
}
