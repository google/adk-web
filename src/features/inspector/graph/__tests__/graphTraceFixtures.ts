// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Traces adk web recorded (attributes trimmed to what the Graph tab reads):
// billing_assistant answering "Show my charges from the last month", and support_agent handing a refund to refunds_agent.
import type { AdkSpan } from '../../../../platform/core/adkTypes.ts';

export const BILLING_TRACE: AdkSpan[] = [
  {
    "name": "invocation",
    "span_id": "15582640158727307325",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": null,
    "start_time": 1792203777592851000,
    "end_time": 1792203785293943000,
    "attributes": {}
  },
  {
    "name": "invoke_agent billing_assistant",
    "span_id": "6561176681481313060",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": "15582640158727307325",
    "start_time": 1792203777599609000,
    "end_time": 1792203785292936000,
    "attributes": {
      "gen_ai.agent.name": "billing_assistant"
    }
  },
  {
    "name": "call_llm",
    "span_id": "7147694255581954655",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": "6561176681481313060",
    "start_time": 1792203777609860000,
    "end_time": 1792203781038914000,
    "attributes": {
      "gcp.vertex.agent.invocation_id": "e-963c10c3-9852-46be-b21a-870dd3ef21a3"
    }
  },
  {
    "name": "generate_content gemini-flash-latest",
    "span_id": "5406897522859225243",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": "7147694255581954655",
    "start_time": 1792203777610136000,
    "end_time": 1792203781025424000,
    "attributes": {
      "gen_ai.agent.name": "billing_assistant",
      "gcp.vertex.agent.invocation_id": "e-963c10c3-9852-46be-b21a-870dd3ef21a3"
    }
  },
  {
    "name": "execute_tool list_recent_charges",
    "span_id": "14998435878843418454",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": "6561176681481313060",
    "start_time": 1792203781032493000,
    "end_time": 1792203781032774000,
    "attributes": {
      "gen_ai.tool.name": "list_recent_charges",
      "gen_ai.agent.name": "billing_assistant",
      "gcp.vertex.agent.tool_call_args": "{}",
      "gcp.vertex.agent.tool_response": "{\"charges\": [{\"date\": \"2026-10-02\", \"description\": \"Order A1001\", \"amount\": 129.0}, {\"date\": \"2026-09-28\", \"description\": \"Refund, order A1003\", \"amount\": -89.99}, {\"date\": \"2026-09-15\", \"description\": \"Trailhead Plus membership\", \"amount\": 49.0}, {\"date\": \"2026-09-14\", \"description\": \"Order A1003\", \"amount\": 89.99}]}"
    }
  },
  {
    "name": "call_llm",
    "span_id": "2590628654390015803",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": "6561176681481313060",
    "start_time": 1792203781041259000,
    "end_time": 1792203785292846000,
    "attributes": {
      "gcp.vertex.agent.invocation_id": "e-963c10c3-9852-46be-b21a-870dd3ef21a3"
    }
  },
  {
    "name": "generate_content gemini-flash-latest",
    "span_id": "13806310723316459328",
    "trace_id": "85244928951272291445924189399408758043",
    "parent_span_id": "2590628654390015803",
    "start_time": 1792203781041377000,
    "end_time": 1792203785285831000,
    "attributes": {
      "gen_ai.agent.name": "billing_assistant",
      "gcp.vertex.agent.invocation_id": "e-963c10c3-9852-46be-b21a-870dd3ef21a3"
    }
  }
];

export const SUPPORT_TRACE: AdkSpan[] = [
  {
    "name": "invocation",
    "span_id": "16948529236464289829",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": null,
    "start_time": 1792203793124516000,
    "end_time": 1792203825404572000,
    "attributes": {}
  },
  {
    "name": "invoke_agent support_agent",
    "span_id": "12281267774589890609",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "16948529236464289829",
    "start_time": 1792203793130904000,
    "end_time": 1792203795748852000,
    "attributes": {
      "gen_ai.agent.name": "support_agent"
    }
  },
  {
    "name": "call_llm",
    "span_id": "13569265577014645341",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "12281267774589890609",
    "start_time": 1792203793132039000,
    "end_time": 1792203795748805000,
    "attributes": {
      "gcp.vertex.agent.invocation_id": "e-d014a014-b909-4741-9106-b59e4ce42728"
    }
  },
  {
    "name": "generate_content gemini-flash-latest",
    "span_id": "5765908578467839043",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "13569265577014645341",
    "start_time": 1792203793132200000,
    "end_time": 1792203795739929000,
    "attributes": {
      "gen_ai.agent.name": "support_agent",
      "gcp.vertex.agent.invocation_id": "e-d014a014-b909-4741-9106-b59e4ce42728"
    }
  },
  {
    "name": "execute_tool transfer_to_agent",
    "span_id": "16699178376859701067",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "12281267774589890609",
    "start_time": 1792203795745288000,
    "end_time": 1792203795745764000,
    "attributes": {
      "gen_ai.tool.name": "transfer_to_agent",
      "gen_ai.agent.name": "support_agent",
      "gcp.vertex.agent.tool_call_args": "{\"agent_name\": \"refunds_agent\"}",
      "gcp.vertex.agent.tool_response": "{\"result\": null}"
    }
  },
  {
    "name": "invoke_agent refunds_agent",
    "span_id": "1282202844755366456",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "16948529236464289829",
    "start_time": 1792203795749223000,
    "end_time": 1792203825404181000,
    "attributes": {
      "gen_ai.agent.name": "refunds_agent"
    }
  },
  {
    "name": "call_llm",
    "span_id": "17242446488297717584",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "1282202844755366456",
    "start_time": 1792203795751479000,
    "end_time": 1792203821131208000,
    "attributes": {
      "gcp.vertex.agent.invocation_id": "e-d014a014-b909-4741-9106-b59e4ce42728"
    }
  },
  {
    "name": "generate_content gemini-flash-latest",
    "span_id": "17847776418246098960",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "17242446488297717584",
    "start_time": 1792203795751675000,
    "end_time": 1792203821126658000,
    "attributes": {
      "gen_ai.agent.name": "refunds_agent",
      "gcp.vertex.agent.invocation_id": "e-d014a014-b909-4741-9106-b59e4ce42728"
    }
  },
  {
    "name": "execute_tool check_return_eligibility",
    "span_id": "16218758255947652536",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "1282202844755366456",
    "start_time": 1792203821129038000,
    "end_time": 1792203821129203000,
    "attributes": {
      "gen_ai.tool.name": "check_return_eligibility",
      "gen_ai.agent.name": "refunds_agent",
      "gcp.vertex.agent.tool_call_args": "{\"order_id\": \"A1001\"}",
      "gcp.vertex.agent.tool_response": "{\"eligible\": false, \"reason\": \"The order has not been delivered.\"}"
    }
  },
  {
    "name": "execute_tool lookup_order",
    "span_id": "16911130964865813279",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "1282202844755366456",
    "start_time": 1792203821129244000,
    "end_time": 1792203821129336000,
    "attributes": {
      "gen_ai.tool.name": "lookup_order",
      "gen_ai.agent.name": "refunds_agent",
      "gcp.vertex.agent.tool_call_args": "{\"order_id\": \"A1001\"}",
      "gcp.vertex.agent.tool_response": "{\"found\": true, \"order_id\": \"A1001\", \"status\": \"shipped\", \"carrier\": \"UPS\", \"eta\": \"2026-10-12\", \"items\": [\"Trail running shoes\"], \"total\": 129.0}"
    }
  },
  {
    "name": "execute_tool (merged)",
    "span_id": "16467337499945639387",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "1282202844755366456",
    "start_time": 1792203821129463000,
    "end_time": 1792203821129520000,
    "attributes": {
      "gen_ai.tool.name": "(merged tools)",
      "gcp.vertex.agent.tool_call_args": "N/A",
      "gcp.vertex.agent.tool_response": "[{\"id\": \"call_1656128\", \"name\": \"check_return_eligibility\", \"response\": {\"eligible\": false, \"reason\": \"The order has not been delivered.\"}}, {\"id\": \"call_1656129\", \"name\": \"lookup_order\", \"response\": {\"found\": true, \"order_id\": \"A1001\", \"status\": \"shipped\", \"carrier\": \"UPS\", \"eta\": \"2026-10-12\", \"items\": [\"Trail running shoes\"], \"total\": 129.0}}]"
    }
  },
  {
    "name": "call_llm",
    "span_id": "6827445978925759924",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "1282202844755366456",
    "start_time": 1792203821131973000,
    "end_time": 1792203825404088000,
    "attributes": {
      "gcp.vertex.agent.invocation_id": "e-d014a014-b909-4741-9106-b59e4ce42728"
    }
  },
  {
    "name": "generate_content gemini-flash-latest",
    "span_id": "17792803043214020928",
    "trace_id": "121725742134972224259155283297672281681",
    "parent_span_id": "6827445978925759924",
    "start_time": 1792203821132042000,
    "end_time": 1792203825401922000,
    "attributes": {
      "gen_ai.agent.name": "refunds_agent",
      "gcp.vertex.agent.invocation_id": "e-d014a014-b909-4741-9106-b59e4ce42728"
    }
  }
];
