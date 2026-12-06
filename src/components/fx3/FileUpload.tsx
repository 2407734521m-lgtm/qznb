import './fx3-controls.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { canPreviewImageType, formatFileSize, partitionAlbumFiles } from './fx3ControlsHelpers';

function UploadIcon() {
  return (
    <svg className="fx3-fileupload-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4" />
      <path d="m6.5 9.5 5.5-5.5 5.5 5.5" />
      <path d="M4 16.5v2A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-2" />
    </svg>
  );
}

/**
 * FileUpload 拖拽上传（第三轮 183）：拖入高亮、点按选图、文件列表预览。
 * 只换入口呈现与拖拽交互：选中的全部文件原样交给 onFiles，
 * 类型校验仍由调用方原有逻辑（相册 image/ 过滤 + media 格式白名单）权威执行；
 * 这里的分区（partitionAlbumFiles，同一 image/ 规则）只决定预览里标不标“已跳过”。
 * 手机没有拖拽：整块上传区就是按钮，点按选图等价可用，按压有 scale 反馈。
 * 预览缩略图用 object URL，批次更换/卸载时回收；HEIC 等浏览器解不了的类型显示文件 chip。
 */
export default function FileUpload({
  accept,
  multiple = true,
  disabled = false,
  onFiles,
  title = '拖拽照片到这里，或点按选择',
  hint = '支持多选，选中后立即开始上传',
  busyTitle = '上传中…',
}: {
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  title?: string;
  hint?: string;
  busyTitle?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const [batch, setBatch] = useState<File[]>([]);

  const partition = useMemo(() => partitionAlbumFiles(batch), [batch]);
  const previewUrls = useMemo(() => {
    const urls = new Map<File, string>();
    for (const file of partition.accepted) {
      if (canPreviewImageType(file.type)) urls.set(file, URL.createObjectURL(file));
    }
    return urls;
  }, [partition]);

  useEffect(() => () => {
    previewUrls.forEach(url => URL.revokeObjectURL(url));
  }, [previewUrls]);

  // 上传区挂载期间拦住浏览器“拖文件到页面就跳转打开”的默认行为，拖偏了也不会丢页面。
  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  function handleFiles(files: File[]) {
    if (!files.length || disabled) return;
    setBatch(files);
    onFiles(files);
  }

  function onDragEnter(event: React.DragEvent) {
    event.preventDefault();
    if (disabled) return;
    dragDepthRef.current += 1;
    setDragActive(true);
  }

  function onDragLeave(event: React.DragEvent) {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    handleFiles(Array.from(event.dataTransfer.files ?? []));
  }

  return (
    <div className="fx3-fileupload">
      <button
        type="button"
        className={`fx3-fileupload-zone${dragActive ? ' is-drag' : ''}`}
        disabled={disabled}
        aria-label={disabled ? busyTitle : title}
        onClick={() => inputRef.current?.click()}
        onDragEnter={onDragEnter}
        onDragOver={event => event.preventDefault()}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <UploadIcon />
        <span className="fx3-fileupload-title">{dragActive ? '松手即可上传' : disabled ? busyTitle : title}</span>
        <span className="fx3-fileupload-hint">{hint}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={event => {
          handleFiles(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      {batch.length > 0 && (
        <ul className="fx3-fileupload-list" aria-label="已选文件">
          {partition.accepted.map((file, index) => {
            const url = previewUrls.get(file);
            return (
              <li key={`${file.name}-${file.size}-${index}`} className="fx3-fileupload-item">
                {url
                  ? <img className="fx3-fileupload-thumb" src={url} alt="" />
                  : <span className="fx3-fileupload-chip" aria-hidden="true">{(file.name.split('.').pop() || '图').slice(0, 3).toUpperCase()}</span>}
                <span className="fx3-fileupload-meta">
                  <span className="fx3-fileupload-name">{file.name}</span>
                  <span className="fx3-fileupload-size">{formatFileSize(file.size)}</span>
                </span>
              </li>
            );
          })}
          {partition.rejected.map((file, index) => (
            <li key={`rejected-${file.name}-${file.size}-${index}`} className="fx3-fileupload-item is-rejected">
              <span className="fx3-fileupload-chip" aria-hidden="true">!</span>
              <span className="fx3-fileupload-meta">
                <span className="fx3-fileupload-name">{file.name}</span>
                <span className="fx3-fileupload-size">{formatFileSize(file.size)}</span>
              </span>
              <span className="fx3-fileupload-rejected-note">已跳过 · 不是图片</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
