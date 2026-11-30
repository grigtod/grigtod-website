export function addUploadHandlers(dropZone, input, onFile, accepts = file => file?.type.startsWith('image/')) {
  const useFile = file => accepts(file) && onFile(file);
  input.addEventListener('change', () => useFile(input.files[0]));
  ['dragenter', 'dragover'].forEach(type => dropZone.addEventListener(type, event => {
    event.preventDefault();
    dropZone.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach(type => dropZone.addEventListener(type, event => {
    event.preventDefault();
    dropZone.classList.remove('dragging');
  }));
  dropZone.addEventListener('drop', event => useFile(event.dataTransfer.files[0]));
}
