// 原样搬自 Roshan089/telegram（MIT）src/component/SwitchButton.js。
// 唯一改动是接线：原版是不受控 checkbox，这里受 checked/onChange 控制，
// 样子（Tailwind 类）一字不动。
export default function RoshanSwitchButton({ checked, onChange, label }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <label className="relative inline-flex items-center cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={event => onChange(event.target.checked)}
        className="sr-only peer"
        aria-label={label}
      />
      <div className="w-9 h-5 bg-gray-200  dark:peer-focus:ring-purple-950 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-purple-950 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-purple-950 after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-purple-900"></div>
    </label>
  );
}
