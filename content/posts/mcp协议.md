---
title: MCP协议
date: 2026-12-29T16:14:00.000+08:00
draft: false
tags:
  - Agent
  - LLM
  - Harnness
  - MCP
categories:
  - 技术
  - Agent
---
MCP是agent中的USB-C接口，一个类比就是JDBC之于没有包装的MySQL协议。

原本的单个接口的实现：
服务端提供有一个接口，比如getorder（id）
假如我们有100个不同语言不同框架的agent，要利用上这个接口，每个agent都要编写一份方法代码，其中包含对于这个接口的获取解析等。

有了MCP之后：
因为MCP的实现有着标准的实现（一般都包含list，call）,agent可以直接用tools/list获取对应接口的相关的描述以及需要的参数等，再调用tool/call获取对应的信息，可以说只需要在MCP列表中添加对应的MCP服务器，其余不需要多余的代码实现就能够接入MCP服务。

MCP和接口外加一层包装的不同：
1. 首先是上边介绍的代码编写，原本对于一个接口，不同的agent要接入，总是要写一部分相关的代码的，有了MCP，因为接口标准化的存在，具体的解析处理都交给agent中的MCP client进行处理就好了，不需要每个agent都去适配代码了。实现了原本M*N 减小为M+N的效果
2. 相比单独的HTTP接口，MCP其实能够囊括更多的服务范围，比如数据库JDBC，或者本地的文件系统调用，其实都可以处理成MCP来使用，而原本的实现的话需要针对不同的服务进行复杂重复的代码适配，MCP将这个过程大大的简化了，或者说能够将这些异构服务全部统一封装进JSON-RPC中



## MCP中server的拆分：


一般不能是一个接口对应一个server 但是最好也不要所有接口放到一个server中 而是按照功能模块进行划分 或者说按照业务域 将相关的部分接口 放到同一个server中 这样更高效 同时也更省token

一般来说把相同功能域，类似权限等级，共享相同鉴权系统，常在同一场景联动的接口放到一起。

分类来说：
1. 按照业务域划分
2. 按照权限与风险等级划分,将不同风险等级或者不同权限要求的接口统一划分
3. 按照底层依赖与运行方式划分，比如数据库驱动实现，本地系统调用实现进行区分划分

此外也要注意MCP接口的粒度划分，不能是REST接口和MCP是一对一的对应关系，这样容易因为描述信息太多导致超出上下文。


使用自动排障中的MySQL的MCP为例,一个比较好的MCP server的划分:
```
自动排障 Agent (Host / MCP Client)
 │
 ├─ 1. host-monitor-ro (主机诊断只读)   ── 底层: SSH / 监控 API / Prometheus
 │     • get_host_health_snapshot      (聚合 CPU / 内存 / 磁盘 / IO / 负载)
 │     • check_service_and_ports       (聚合进程状态 + 端口监听)
 │     • search_service_logs           (按时间窗/关键字过滤并截断，防日志炸上下文)
 │
 ├─ 2. mysql-diag-ro (MySQL 诊断只读)   ── 底层: JDBC + 专用只读账号
 │     • get_active_locks_and_threads  (聚合活跃查询 + 锁等待，过滤 Sleep 空闲连接)
 │     • get_slow_sql_summary          (按耗时/次数聚合 Top-K 慢 SQL)
 │     • inspect_table_and_explain     (表结构索引 + EXPLAIN 执行计划)
 │     • run_readonly_select           (兜底查数，强制只读 + 自动加 LIMIT)
 │
 └─ 3. ops-remediation (修复写操作，可选) ─ 独立高权限 Token + 人工审批确认
       • kill_mysql_query / restart_service
```

这里的划分思路就是，对于相关服务器指标，如CPU使用率，内存占用情况，以及进程等情况的查询，放到一个server中。然后对于MySQL的部分进行聚合，对于表的查询，慢SQL的查询等进行一个聚合，最后一个部分则是对于高危险度的操作进行聚合，包括Kill进程，或者是服务器重启操作，直接聚合为一个单独的server。
这里的划分体现了业务域的划分，鉴权系统的划分，不同服务底层实现差异的划分以及操作危险等级的划分。

