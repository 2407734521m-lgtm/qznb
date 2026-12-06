// chatscope 根入口会把带 FontAwesome 的按钮组件整包打进分块；
// 私信页只用五个组件，走 dist/es 深路径按需引入。深路径没有自带
// 类型声明，这里把根包的类型转接过来，运行时仍走深路径模块。
declare module '@chatscope/chat-ui-kit-react/dist/es/MessageList' {
  import { MessageList } from '@chatscope/chat-ui-kit-react';
  export { MessageList };
  export default MessageList;
}

declare module '@chatscope/chat-ui-kit-react/dist/es/Message' {
  import { Message } from '@chatscope/chat-ui-kit-react';
  export { Message };
  export default Message;
}

declare module '@chatscope/chat-ui-kit-react/dist/es/MessageGroup' {
  import { MessageGroup } from '@chatscope/chat-ui-kit-react';
  export { MessageGroup };
  export default MessageGroup;
}

declare module '@chatscope/chat-ui-kit-react/dist/es/MessageSeparator' {
  import { MessageSeparator } from '@chatscope/chat-ui-kit-react';
  export { MessageSeparator };
  export default MessageSeparator;
}

declare module '@chatscope/chat-ui-kit-react/dist/es/TypingIndicator' {
  import { TypingIndicator } from '@chatscope/chat-ui-kit-react';
  export { TypingIndicator };
  export default TypingIndicator;
}
