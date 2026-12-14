---
title: SSE流式输出
date: 2026-12-14T21:54:00.000+08:00
draft: false
tags:
  - SSE
  - LLM
  - Agent
categories:
  - learn
---
重点：
1. LLM的SSE流式输出，底层实现是HTTP/HTTPS协议，与websocket无关
2. 通过设置http请求的type为text/stream  保持http连接实现流式输出


## 1.SSE的底层实现
SSE通过保持同一个http响应不结束来持续传输数据,实现在同一个HTTP连接中分多次发送多个数据包，实现流式输出。本质是单向推送.

具体实现：
（1）sse向服务端发送请求，将其中stream字段置为true(注意这里不是http请求要求,而是一般LLM Api定义的业务参数)
（2）服务端识别参数之后，采用SSE的方式返回数据。服务端返回http请求，并且设置http请求头：content-type：text/event-stream。
（3）此后可以多次返回数据data。
（4）最终数据发送完成之后，服务端返回规定字段，比如[done]，表示数据发送结束(同样是LLM Api的一般规定,而非http请求要求)。

可能与此混淆的一个机制是http的 keep alive机制，keep alive机制是不同的http请求复用同一个TCP连接，本质上是不同的http连接，而SSE底层是同一个http连接，但是分多次发送数据包。


## 2.WebSocket底层实现
WebSocket与http/https类似是一种应用层协议，其主要用于双向全双工通信。实现的是全双工双向通信,一般使用在实时聊天或者在线游戏中.

底层使用TCP长连接实现。

实现步骤：
1. 服务端和客户端经过三次握手建立TCP连接
2. 客户端发送http请求，其中标识connection:upgrade 以及 Upgrade:websocket,表示将连接升级至websocket连接
3. 服务端返回http响应switching protocol 表示同意升级至websocket
4.继续复用原本的TCP连接,但是不再使用http请求和响应格式,而是使用websocket自己定义的数据帧格式进行水传输.
