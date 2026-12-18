```mermaid
sequenceDiagram
  User->>Editor: 输入 Markdown
  Editor->>Adapter: 序列化与校验
  Adapter-->>Editor: 返回统一文档
```
