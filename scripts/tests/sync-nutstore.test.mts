// 同一套两设备用例，云端换成行为与坚果云一致的服务器；与 sync-e2e 并行跑
process.env.SYNC_TEST_NUTSTORE = '1'
await import('./sync-e2e.test.mts')
